import { timingSafeEqual } from "node:crypto";
import type { createApplicationDatabase } from "../../shared/database.js";
import { currentRequestCorrelation } from "../../shared/request-correlation.js";
import { emailKey } from "./authentication.service.js";
import type { EmployeeInvitationRecord } from "./invitations.service.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "query" | "transaction"
>;
type Row = {
  id: string;
  accountId: string;
  revision: string;
  purpose: string;
  profile: string;
  lifecycle: string;
  securityLocked: boolean;
  resetRequired: boolean;
  targetEmail: string;
  currentEmailKey: string;
  tokenDigest: Buffer;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  unexpired: boolean;
  hasCredential: boolean;
};
const select = `SELECT i.id,i.account_id AS "accountId",a.revision::text AS revision,
 i.purpose,a.profile,a.lifecycle,a.security_locked AS "securityLocked",
 a.credential_reset_required AS "resetRequired",i.target_email AS "targetEmail",
 a.email_key AS "currentEmailKey",i.token_digest AS "tokenDigest",
 i.expires_at AS "expiresAt",i.consumed_at AS "consumedAt",i.revoked_at AS "revokedAt",
 i.expires_at>clock_timestamp() AS unexpired,
 EXISTS(SELECT 1 FROM public.credentials c WHERE c.account_id=a.id) AS "hasCredential"
 FROM public.invitations i JOIN public.accounts a ON a.id=i.account_id`;
function usable(
  row: Row | undefined,
  digest: Buffer,
  revision?: number,
): row is Row {
  const accountRevision = Number(row?.revision);
  return (
    !!row &&
    row.purpose === "employee" &&
    row.profile === "employee" &&
    row.lifecycle === "invited" &&
    row.securityLocked === false &&
    row.resetRequired === false &&
    row.hasCredential === false &&
    row.consumedAt === null &&
    row.revokedAt === null &&
    row.unexpired === true &&
    Buffer.isBuffer(row.tokenDigest) &&
    row.tokenDigest.length === 32 &&
    timingSafeEqual(row.tokenDigest, digest) &&
    emailKey(row.targetEmail) === row.currentEmailKey &&
    Number.isSafeInteger(accountRevision) &&
    accountRevision > 0 &&
    (revision === undefined || accountRevision === revision) &&
    Number.isSafeInteger(row.expiresAt.getTime())
  );
}
// Dormant acceptance adapter. Issuance, trusted delivery and HTTP exposure are separate gates.
export function createEmployeeInvitationAcceptanceRepository(
  database: Database,
) {
  return {
    async findByDigest(
      digest: Buffer,
    ): Promise<EmployeeInvitationRecord | null> {
      if (!Buffer.isBuffer(digest) || digest.length !== 32) return null;
      const result = await database.query<Row>(
        `${select} WHERE i.token_digest=$1`,
        [digest],
      );
      const row = result.rows[0];
      if (!usable(row, digest)) return null;
      return {
        id: row.id,
        accountId: row.accountId,
        accountRevision: Number(row.revision),
        purpose: "employee",
        profile: "employee",
        lifecycle: "invited",
        securityLocked: false,
        targetEmail: row.targetEmail,
        currentEmailKey: row.currentEmailKey,
        tokenDigest: row.tokenDigest,
        expiresAt: row.expiresAt.getTime(),
        consumed: false,
        revoked: false,
      };
    },
    async activateAtomic(input: {
      invitationId: string;
      accountId: string;
      expectedRevision: number;
      digest: Buffer;
      passwordHash: string;
      now: number;
    }): Promise<"activated" | "denied"> {
      if (
        !Buffer.isBuffer(input.digest) ||
        input.digest.length !== 32 ||
        !Number.isSafeInteger(input.expectedRevision) ||
        input.expectedRevision < 1 ||
        !Number.isSafeInteger(input.now) ||
        input.now < 0 ||
        !input.passwordHash
      )
        return "denied";
      return database.transaction(async (tx) => {
        // The initial lookup is only a hint for lock ordering. All evidence is reread
        // after the account lock; a concurrent revocation/activation cannot be bypassed.
        const hint = await tx.query<{ account_id: string }>(
          "SELECT account_id FROM public.invitations WHERE id=$1 AND token_digest=$2",
          [input.invitationId, input.digest],
        );
        if (
          hint.rows.length !== 1 ||
          hint.rows[0]!.account_id !== input.accountId
        )
          return "denied";
        await tx.query(
          "SELECT id FROM public.accounts WHERE id=$1 FOR UPDATE",
          [input.accountId],
        );
        const locked = await tx.query<Row>(
          `${select} WHERE i.id=$1 AND i.account_id=$2 FOR UPDATE OF i`,
          [input.invitationId, input.accountId],
        );
        const row = locked.rows[0];
        if (!usable(row, input.digest, input.expectedRevision)) return "denied";
        const consumed = await tx.query(
          `UPDATE public.invitations SET consumed_at=clock_timestamp()
           WHERE id=$1 AND account_id=$2 AND token_digest=$3
           AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
           RETURNING id`,
          [input.invitationId, input.accountId, input.digest],
        );
        if (consumed.rowCount !== 1) return "denied";
        const credential = await tx.query(
          "INSERT INTO public.credentials(account_id,password_hash) VALUES($1,$2) RETURNING account_id",
          [input.accountId, input.passwordHash],
        );
        if (credential.rowCount !== 1)
          throw new Error("INVITATION_ACTIVATION_FAILED");
        const updated = await tx.query(
          `UPDATE public.accounts SET lifecycle='active',revision=revision+1,auth_epoch=auth_epoch+1
           WHERE id=$1 AND profile='employee' AND lifecycle='invited' AND revision=$2
           AND security_locked=false AND credential_reset_required=false RETURNING revision::text`,
          [input.accountId, input.expectedRevision],
        );
        if (updated.rows.length !== 1)
          throw new Error("INVITATION_ACTIVATION_FAILED");
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
           VALUES($1,'EMPLOYEE_INVITATION_ACCEPTED','account',$1,$2,$3,ARRAY['lifecycle']::text[])`,
          [
            input.accountId,
            currentRequestCorrelation(),
            updated.rows[0]!.revision,
          ],
        );
        return "activated";
      });
    },
  };
}
