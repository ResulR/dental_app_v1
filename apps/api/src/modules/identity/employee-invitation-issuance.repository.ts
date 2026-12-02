import { randomUUID } from "node:crypto";
import type {
  createApplicationDatabase,
  DatabaseExecutor,
} from "../../shared/database.js";
import { currentRequestCorrelation } from "../../shared/request-correlation.js";
import {
  hasEffectivePermission,
  isCurrentOwner,
} from "../permissions/index.js";
import type { PermissionContext } from "../permissions/index.js";
import { emailKey } from "./authentication.service.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "transaction"
>;
type Actor = {
  accountId: string;
  sessionId?: string;
  profile: PermissionContext["profile"];
};
type Current = PermissionContext & { id: string };
type MailAppender = (
  tx: DatabaseExecutor,
  input: {
    invitationId: string;
    token: string;
    origin: string;
    landingUrl: string;
  },
) => Promise<void>;
async function authorized(
  tx: DatabaseExecutor,
  actor: Actor,
  targetId?: string,
) {
  if (!actor.sessionId || actor.accountId === targetId) return false;
  await tx.query(
    "SELECT id FROM public.accounts WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",
    [[actor.accountId, ...(targetId ? [targetId] : [])]],
  );
  await tx.query("LOCK TABLE public.account_grants IN SHARE MODE");
  const session = await tx.query(
    `SELECT s.id FROM public.sessions s JOIN public.accounts a ON a.id=s.account_id
     JOIN public.session_limits l ON l.session_id=s.id AND l.account_id=a.id
     WHERE s.id=$1 AND s.account_id=$2 AND s.revoked_at IS NULL AND s.auth_epoch=a.auth_epoch
     AND s.created_at<=clock_timestamp() AND s.expires_at>clock_timestamp()
     AND l.expires_at=s.expires_at AND l.absolute_expires_at>=s.expires_at
     AND l.absolute_expires_at>clock_timestamp() FOR SHARE OF s`,
    [actor.sessionId, actor.accountId],
  );
  if (session.rows.length !== 1) return false;
  const result = await tx.query<Current>(
    `SELECT a.id,a.profile,a.lifecycle,a.security_locked AS "securityLocked",
     a.credential_reset_required AS "resetRequired",true AS "sessionValid",
     EXISTS(SELECT 1 FROM public.owner_slot o WHERE o.singleton=1 AND o.account_id=a.id) AS "ownerCurrent",
     ARRAY(SELECT g.permission_code FROM public.account_grants g WHERE g.account_id=a.id ORDER BY g.permission_code) AS grants
     FROM public.accounts a WHERE a.id=$1`,
    [actor.accountId],
  );
  const row = result.rows[0];
  return (
    !!row &&
    row.profile === actor.profile &&
    (isCurrentOwner(row) ||
      (row.profile === "admin" &&
        hasEffectivePermission(row, "employees.create")))
  );
}
// No default lifetime, URL, admission policy or sender is supplied by this adapter.
// Its caller must inject a trusted encrypted outbox appender in the same transaction.
export function createEmployeeInvitationIssuanceRepository(
  database: Database,
  mail: MailAppender,
  urls: { origin: string; landingUrl: string },
) {
  return {
    authorize: (actor: Actor, action: "employees.create") =>
      action === "employees.create"
        ? database.transaction((tx) => authorized(tx, actor))
        : Promise.resolve(false),
    async issueAtomic(
      actor: Actor,
      input: {
        emailOriginal: string;
        emailKey: string;
        profile: "employee";
        token: string;
        digest: Buffer;
        expiresAt: number;
      },
    ): Promise<"invited" | "conflict" | "denied"> {
      if (
        input.profile !== "employee" ||
        !Buffer.isBuffer(input.digest) ||
        input.digest.length !== 32 ||
        !Number.isSafeInteger(input.expiresAt) ||
        input.expiresAt <= 0 ||
        !Number.isFinite(new Date(input.expiresAt).getTime()) ||
        emailKey(input.emailOriginal) !== input.emailKey
      )
        return "denied";
      try {
        return await database.transaction(async (tx) => {
          if (!(await authorized(tx, actor))) return "denied";
          const existing = await tx.query(
            "SELECT id FROM public.accounts WHERE email_key=$1",
            [input.emailKey],
          );
          if (existing.rows.length) return "conflict";
          const accountId = randomUUID(),
            invitationId = randomUUID();
          await tx.query(
            `INSERT INTO public.accounts(id,profile,email_original,email_key,lifecycle)
             VALUES($1,'employee',$2,$3,'invited')`,
            [accountId, input.emailOriginal, input.emailKey],
          );
          await tx.query(
            `INSERT INTO public.invitations(id,account_id,created_by,target_email,purpose,token_digest,expires_at)
             VALUES($1,$2,$3,$4,'employee',$5,$6)`,
            [
              invitationId,
              accountId,
              actor.accountId,
              input.emailOriginal,
              input.digest,
              new Date(input.expiresAt),
            ],
          );
          await mail(tx, {
            invitationId,
            token: input.token,
            origin: urls.origin,
            landingUrl: urls.landingUrl,
          });
          await tx.query(
            `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
             VALUES($1,'EMPLOYEE_INVITATION_ISSUED','account',$2,$3,1,ARRAY['lifecycle']::text[])`,
            [actor.accountId, accountId, currentRequestCorrelation()],
          );
          return "invited";
        });
      } catch (error) {
        if ((error as { code?: string }).code === "23505") return "conflict";
        throw error;
      }
    },
    async revokeAtomic(
      actor: Actor,
      targetId: string,
      expectedRevision: number,
    ) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
        return "denied" as const;
      return database.transaction(async (tx) => {
        if (!(await authorized(tx, actor, targetId))) return "denied" as const;
        const target = await tx.query<{ revision: string }>(
          "SELECT revision::text FROM public.accounts WHERE id=$1 AND profile='employee' AND lifecycle='invited' AND security_locked=false",
          [targetId],
        );
        if (target.rows.length !== 1) return "denied" as const;
        if (Number(target.rows[0]!.revision) !== expectedRevision)
          return "conflict" as const;
        const revoked = await tx.query(
          `UPDATE public.invitations SET revoked_at=GREATEST(clock_timestamp(),created_at)
           WHERE account_id=$1 AND purpose='employee' AND consumed_at IS NULL
           AND revoked_at IS NULL RETURNING id`,
          [targetId],
        );
        if (revoked.rows.length !== 1) return "denied" as const;
        const updated = await tx.query(
          `UPDATE public.accounts SET revision=revision+1,auth_epoch=auth_epoch+1
           WHERE id=$1 AND revision=$2 AND lifecycle='invited' RETURNING revision::text`,
          [targetId, expectedRevision],
        );
        if (updated.rows.length !== 1)
          throw new Error("INVITATION_REVOCATION_FAILED");
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
           VALUES($1,'EMPLOYEE_INVITATION_REVOKED','account',$2,$3,$4,ARRAY[]::text[])`,
          [
            actor.accountId,
            targetId,
            currentRequestCorrelation(),
            updated.rows[0]!.revision,
          ],
        );
        return "revoked" as const;
      });
    },
  };
}
