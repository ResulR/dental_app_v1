import type { createApplicationDatabase } from "../../shared/database.js";
import { currentRequestCorrelation } from "../../shared/request-correlation.js";
import { emailKey } from "../identity/index.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "transaction"
>;
type Actor = {
  accountId: string;
  profile: "owner" | "admin" | "employee" | "clinic";
  clinicId?: string;
};

// Dormant request adapter. A decision and confirmation require separate guarded
// transactions and private challenge/notice appenders before any route is enabled.
export function createClinicEmailChangeRequestRepository(
  database: Database,
  identity: { accountId: string; sessionId: string },
) {
  return {
    async createAtomic(
      actor: Actor,
      input: {
        clinicId: string;
        newEmailOriginal: string;
        newEmailKey: string;
        expectedRevision: number;
      },
    ): Promise<"created" | "conflict" | "denied"> {
      if (
        actor.profile !== "clinic" ||
        actor.accountId !== identity.accountId ||
        actor.clinicId !== input.clinicId ||
        emailKey(input.newEmailOriginal) !== input.newEmailKey ||
        !Number.isSafeInteger(input.expectedRevision) ||
        input.expectedRevision < 1
      )
        return "denied";
      return database.transaction(async (tx) => {
        // Account before session: suspension and epoch changes serialize with this write.
        const account = await tx.query<{
          profile: string;
          lifecycle: string;
          security_locked: boolean;
          credential_reset_required: boolean;
          email_original: string;
          email_key: string;
        }>(
          `SELECT profile,lifecycle,security_locked,credential_reset_required,email_original,email_key
           FROM public.accounts WHERE id=$1 FOR SHARE`,
          [identity.accountId],
        );
        const row = account.rows[0];
        if (
          !row ||
          row.profile !== "clinic" ||
          row.lifecycle !== "active" ||
          row.security_locked ||
          row.credential_reset_required ||
          emailKey(row.email_original) !== row.email_key ||
          row.email_key === input.newEmailKey
        )
          return "denied";
        const session = await tx.query(
          `SELECT s.id FROM public.sessions s JOIN public.accounts a ON a.id=s.account_id
           JOIN public.session_limits l ON l.session_id=s.id
           WHERE s.id=$1 AND s.account_id=$2 AND s.revoked_at IS NULL
           AND s.expires_at>clock_timestamp() AND l.absolute_expires_at>clock_timestamp()
           AND s.auth_epoch=a.auth_epoch FOR SHARE OF s`,
          [identity.sessionId, identity.accountId],
        );
        if (session.rows.length !== 1) return "denied";
        const clinic = await tx.query<{
          revision: string;
          account_id: string;
          review_state: string;
          suspended: boolean;
        }>(
          `SELECT revision::text,account_id,review_state,suspended FROM public.clinics
           WHERE id=$1 FOR UPDATE`,
          [input.clinicId],
        );
        const target = clinic.rows[0];
        if (
          !target ||
          target.account_id !== identity.accountId ||
          target.review_state !== "approved" ||
          target.suspended
        )
          return "denied";
        if (target.revision !== String(input.expectedRevision))
          return "conflict";
        const pending = await tx.query(
          `SELECT id FROM public.clinic_email_changes WHERE clinic_id=$1
           AND decision IN ('pending','approved') AND consumed_at IS NULL AND revoked_at IS NULL FOR UPDATE`,
          [input.clinicId],
        );
        if (pending.rows.length) return "conflict";
        const next = input.expectedRevision + 1;
        if (!Number.isSafeInteger(next))
          throw new Error("CLINIC_REVISION_EXHAUSTED");
        const inserted = await tx.query<{ id: string }>(
          `INSERT INTO public.clinic_email_changes
           (clinic_id,account_id,requested_by,old_email,old_email_key,proposed_email,proposed_email_key)
           VALUES($1,$2,$2,$3,$4,$5,$6) RETURNING id`,
          [
            input.clinicId,
            identity.accountId,
            row.email_original,
            row.email_key,
            input.newEmailOriginal,
            input.newEmailKey,
          ],
        );
        if (inserted.rows.length !== 1)
          throw new Error("EMAIL_CHANGE_REQUEST_FAILED");
        const updated = await tx.query(
          `UPDATE public.clinics SET revision=revision+1 WHERE id=$1 AND account_id=$2 AND revision=$3 RETURNING id`,
          [input.clinicId, identity.accountId, input.expectedRevision],
        );
        if (updated.rowCount !== 1)
          throw new Error("EMAIL_CHANGE_REQUEST_FAILED");
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
           VALUES($1,'CLINIC_EMAIL_CHANGE_REQUESTED','clinic',$2,$3,$4,ARRAY['email']::text[])`,
          [
            identity.accountId,
            input.clinicId,
            currentRequestCorrelation(),
            next,
          ],
        );
        return "created";
      });
    },
  };
}
