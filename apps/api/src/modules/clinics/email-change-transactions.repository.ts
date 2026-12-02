import { timingSafeEqual } from "node:crypto";
import type {
  createApplicationDatabase,
  DatabaseExecutor,
} from "../../shared/database.js";
import { currentRequestCorrelation } from "../../shared/request-correlation.js";
import { emailKey } from "../identity/index.js";
import type { EmailChangeRecord } from "./email-change.service.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "query" | "transaction"
>;
type Actor = {
  accountId: string;
  profile: "owner" | "admin" | "employee" | "clinic";
  clinicId?: string;
};
type Row = {
  id: string;
  clinic_id: string;
  account_id: string;
  old_email: string;
  old_email_key: string;
  proposed_email: string;
  proposed_email_key: string;
  decision: string;
  revision: string;
  token_digest: Buffer | null;
  expires_at: Date | null;
  consumed_at: Date | null;
  revoked_at: Date | null;
  unexpired: boolean;
  account_email: string;
  account_key: string;
  auth_epoch: string;
  lifecycle: string;
  security_locked: boolean;
  reset_required: boolean;
  clinic_account: string;
  review_state: string;
  suspended: boolean;
};
const select = `SELECT c.*,c.revision::text,c.expires_at>clock_timestamp() AS unexpired,
 a.email_original AS account_email,a.email_key AS account_key,a.auth_epoch::text,
 a.lifecycle,a.security_locked,a.credential_reset_required AS reset_required,
 k.account_id AS clinic_account,k.review_state,k.suspended
 FROM public.clinic_email_changes c JOIN public.accounts a ON a.id=c.account_id
 JOIN public.clinics k ON k.id=c.clinic_id`;
function match(row: Row, digest: Buffer) {
  return (
    Buffer.isBuffer(row.token_digest) &&
    row.token_digest.length === 32 &&
    timingSafeEqual(row.token_digest, digest)
  );
}
async function account(tx: DatabaseExecutor, accountId: string) {
  return tx.query("SELECT id FROM public.accounts WHERE id=$1 FOR UPDATE", [
    accountId,
  ]);
}
async function session(
  tx: DatabaseExecutor,
  identity: { accountId: string; sessionId: string },
) {
  const r = await tx.query(
    `SELECT s.id FROM public.sessions s JOIN public.accounts a ON a.id=s.account_id
 JOIN public.session_limits l ON l.session_id=s.id WHERE s.id=$1 AND s.account_id=$2
 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
 AND l.absolute_expires_at>clock_timestamp() AND s.auth_epoch=a.auth_epoch
 AND a.lifecycle='active' AND NOT a.security_locked AND NOT a.credential_reset_required
 FOR SHARE OF s`,
    [identity.sessionId, identity.accountId],
  );
  return r.rows.length === 1;
}
// Both appenders must INSERT encrypted, context-bound mail into this transaction.
// A missing/failing appender aborts the transaction; no sender or route is installed.
export function createClinicEmailChangeTransactionsRepository(
  database: Database,
  identity: { accountId: string; sessionId: string },
  appendChallenge: (
    tx: DatabaseExecutor,
    row: Row,
    challenge: { token: string; digest: Buffer; expiresAt: number },
  ) => Promise<void>,
  appendOldAddressNotice: (
    tx: DatabaseExecutor,
    row: Row,
    newEpoch: string,
  ) => Promise<void>,
) {
  return {
    async decideAtomic(
      actor: Actor,
      requestId: string,
      input: {
        expectedRevision: number;
        decision: "approved" | "refused";
        challenge?: { token: string; digest: Buffer; expiresAt: number };
      },
    ): Promise<"approved" | "refused" | "conflict" | "denied"> {
      if (
        actor.accountId !== identity.accountId ||
        !["owner", "admin"].includes(actor.profile) ||
        !Number.isSafeInteger(input.expectedRevision) ||
        input.expectedRevision < 1 ||
        (input.decision === "approved") !== !!input.challenge ||
        (input.challenge &&
          (!Buffer.isBuffer(input.challenge.digest) ||
            input.challenge.digest.length !== 32 ||
            !Number.isSafeInteger(input.challenge.expiresAt)))
      )
        return "denied";
      return database.transaction(async (tx) => {
        await account(tx, identity.accountId);
        if (!(await session(tx, identity))) return "denied";
        await tx.query("LOCK TABLE public.account_grants IN SHARE MODE");
        const rights = await tx.query<{
          profile: string;
          owner: boolean;
          managed: boolean;
        }>(
          `SELECT a.profile,
      EXISTS(SELECT 1 FROM public.owner_slot WHERE account_id=a.id) AS owner,
      EXISTS(SELECT 1 FROM public.account_grants WHERE account_id=a.id AND permission_code='clinics.manage') AS managed
      FROM public.accounts a WHERE a.id=$1`,
          [identity.accountId],
        );
        const right = rights.rows[0];
        if (
          !right ||
          right.profile !== actor.profile ||
          !(
            (right.profile === "owner" && right.owner) ||
            (right.profile === "admin" && right.managed)
          )
        )
          return "denied";
        const hint = await tx.query<{ account_id: string; clinic_id: string }>(
          "SELECT account_id,clinic_id FROM public.clinic_email_changes WHERE id=$1",
          [requestId],
        );
        if (hint.rows.length !== 1) return "denied";
        await account(tx, hint.rows[0]!.account_id);
        await tx.query("SELECT id FROM public.clinics WHERE id=$1 FOR UPDATE", [
          hint.rows[0]!.clinic_id,
        ]);
        const locked = await tx.query<Row>(
          `${select} WHERE c.id=$1 FOR UPDATE OF c`,
          [requestId],
        );
        const row = locked.rows[0];
        if (
          !row ||
          row.account_id !== row.clinic_account ||
          row.lifecycle !== "active" ||
          row.security_locked ||
          row.reset_required ||
          row.review_state !== "approved" ||
          row.suspended ||
          row.account_key !== row.old_email_key ||
          row.account_email !== row.old_email ||
          emailKey(row.proposed_email) !== row.proposed_email_key
        )
          return "denied";
        if (
          row.revision !== String(input.expectedRevision) ||
          row.decision !== "pending" ||
          row.revoked_at ||
          row.consumed_at
        )
          return "conflict";
        const updated = await tx.query(
          `UPDATE public.clinic_email_changes SET decision=$2,decided_by=$3,
      decided_at=clock_timestamp(),revision=revision+1,token_digest=$4,expires_at=$5
      WHERE id=$1 AND revision=$6 AND decision='pending' AND revoked_at IS NULL RETURNING id`,
          [
            requestId,
            input.decision,
            identity.accountId,
            input.challenge?.digest ?? null,
            input.challenge ? new Date(input.challenge.expiresAt) : null,
            input.expectedRevision,
          ],
        );
        if (updated.rowCount !== 1)
          throw new Error("EMAIL_CHANGE_DECISION_FAILED");
        if (input.challenge) await appendChallenge(tx, row, input.challenge);
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
     VALUES($1,$2,'clinic',$3,$4,$5,ARRAY['email']::text[])`,
          [
            identity.accountId,
            input.decision === "approved"
              ? "CLINIC_EMAIL_CHANGE_APPROVED"
              : "CLINIC_EMAIL_CHANGE_REFUSED",
            row.clinic_id,
            currentRequestCorrelation(),
            input.expectedRevision + 1,
          ],
        );
        return input.decision;
      });
    },
    async findByDigest(digest: Buffer): Promise<EmailChangeRecord | null> {
      if (!Buffer.isBuffer(digest) || digest.length !== 32) return null;
      const result = await database.query<Row>(
        `${select} WHERE c.token_digest=$1`,
        [digest],
      );
      const row = result.rows[0];
      if (
        !row ||
        !match(row, digest) ||
        row.decision !== "approved" ||
        !row.unexpired ||
        row.account_id !== row.clinic_account ||
        row.account_email !== row.old_email ||
        row.account_key !== row.old_email_key ||
        row.lifecycle !== "active" ||
        row.security_locked ||
        row.reset_required ||
        row.suspended ||
        row.review_state !== "approved"
      )
        return null;
      return {
        id: row.id,
        revision: Number(row.revision),
        decision: "approved",
        tokenDigest: row.token_digest,
        expiresAt: row.expires_at?.getTime() ?? null,
        consumed: !!row.consumed_at,
        revoked: !!row.revoked_at,
      };
    },
    async activateAtomic(input: {
      requestId: string;
      expectedRevision: number;
      digest: Buffer;
      now: number;
    }): Promise<"activated" | "conflict" | "denied"> {
      if (
        !Buffer.isBuffer(input.digest) ||
        input.digest.length !== 32 ||
        !Number.isSafeInteger(input.expectedRevision) ||
        !Number.isSafeInteger(input.now)
      )
        return "denied";
      return database.transaction(async (tx) => {
        const hint = await tx.query<{ account_id: string; clinic_id: string }>(
          "SELECT account_id,clinic_id FROM public.clinic_email_changes WHERE id=$1 AND token_digest=$2",
          [input.requestId, input.digest],
        );
        if (hint.rows.length !== 1) return "denied";
        await account(tx, hint.rows[0]!.account_id);
        await tx.query("SELECT id FROM public.clinics WHERE id=$1 FOR UPDATE", [
          hint.rows[0]!.clinic_id,
        ]);
        const result = await tx.query<Row>(
          `${select} WHERE c.id=$1 FOR UPDATE OF c`,
          [input.requestId],
        );
        const row = result.rows[0];
        if (
          !row ||
          !match(row, input.digest) ||
          row.account_id !== row.clinic_account ||
          row.lifecycle !== "active" ||
          row.security_locked ||
          row.reset_required ||
          row.review_state !== "approved" ||
          row.suspended ||
          row.account_email !== row.old_email ||
          row.account_key !== row.old_email_key ||
          emailKey(row.proposed_email) !== row.proposed_email_key
        )
          return "denied";
        if (row.revision !== String(input.expectedRevision)) return "conflict";
        if (
          row.decision !== "approved" ||
          row.consumed_at ||
          row.revoked_at ||
          !row.unexpired ||
          !row.expires_at ||
          row.expires_at.getTime() <= input.now
        )
          return "denied";
        const consumed = await tx.query(
          `UPDATE public.clinic_email_changes SET consumed_at=clock_timestamp(),revision=revision+1
      WHERE id=$1 AND revision=$2 AND token_digest=$3 AND decision='approved'
      AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() RETURNING id`,
          [input.requestId, input.expectedRevision, input.digest],
        );
        if (consumed.rowCount !== 1) return "denied";
        const changed = await tx.query<{ auth_epoch: string }>(
          `UPDATE public.accounts SET email_original=$2,email_key=$3,
      auth_epoch=auth_epoch+1,revision=revision+1 WHERE id=$1 AND email_key=$4 AND lifecycle='active'
      AND NOT security_locked RETURNING auth_epoch::text`,
          [
            row.account_id,
            row.proposed_email,
            row.proposed_email_key,
            row.old_email_key,
          ],
        );
        if (changed.rows.length !== 1)
          throw new Error("EMAIL_CHANGE_ACTIVATION_FAILED");
        await tx.query(
          `UPDATE public.sessions SET revoked_at=GREATEST(clock_timestamp(),created_at)
      WHERE account_id=$1 AND revoked_at IS NULL`,
          [row.account_id],
        );
        await appendOldAddressNotice(tx, row, changed.rows[0]!.auth_epoch);
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
      VALUES($1,'CLINIC_EMAIL_CHANGED','clinic',$2,$3,$4,ARRAY['email']::text[])`,
          [
            row.account_id,
            row.clinic_id,
            currentRequestCorrelation(),
            input.expectedRevision + 1,
          ],
        );
        return "activated";
      });
    },
  };
}
