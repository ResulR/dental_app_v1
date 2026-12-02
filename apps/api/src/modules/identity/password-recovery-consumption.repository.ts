import { timingSafeEqual } from "node:crypto";
import type {
  createApplicationDatabase,
  DatabaseExecutor,
} from "../../shared/database.js";
import { currentRequestCorrelation } from "../../shared/request-correlation.js";
import type { RecoveryRecord } from "./recovery.service.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "query" | "transaction"
>;
type Row = {
  id: string;
  accountId: string;
  tokenDigest: Buffer;
  authEpoch: string;
  currentAuthEpoch: string;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  lifecycle: string;
  securityLocked: boolean;
  email: string;
  unexpired: boolean;
};
const select = `SELECT t.id,t.account_id AS "accountId",t.token_digest AS "tokenDigest",
 t.auth_epoch::text AS "authEpoch",a.auth_epoch::text AS "currentAuthEpoch",
 t.expires_at AS "expiresAt",t.consumed_at AS "consumedAt",t.revoked_at AS "revokedAt",
 a.lifecycle,a.security_locked AS "securityLocked",a.email_original AS email,
 t.expires_at>clock_timestamp() AS unexpired
 FROM public.password_recovery_tokens t JOIN public.accounts a ON a.id=t.account_id`;
function usable(
  row: Row | undefined,
  digest: Buffer,
  epoch?: string,
): row is Row {
  return (
    !!row &&
    row.lifecycle === "active" &&
    row.securityLocked === false &&
    row.consumedAt === null &&
    row.revokedAt === null &&
    row.unexpired === true &&
    Buffer.isBuffer(row.tokenDigest) &&
    row.tokenDigest.length === 32 &&
    timingSafeEqual(row.tokenDigest, digest) &&
    /^[0-9]+$/.test(row.authEpoch) &&
    row.authEpoch === row.currentAuthEpoch &&
    (epoch === undefined || epoch === row.authEpoch) &&
    Number.isSafeInteger(row.expiresAt.getTime())
  );
}
// The injected notice MUST persist a private security notice in this transaction.
// No public route can use this adapter without a qualified notice implementation.
export function createPasswordRecoveryConsumptionRepository(
  database: Database,
  securityNotice: (
    tx: DatabaseExecutor,
    accountId: string,
    email: string,
    epoch: string,
    requestId: string,
  ) => Promise<void>,
) {
  return {
    async findByDigest(digest: Buffer): Promise<RecoveryRecord | null> {
      if (!Buffer.isBuffer(digest) || digest.length !== 32) return null;
      const result = await database.query<Row>(
        `${select} WHERE t.token_digest=$1`,
        [digest],
      );
      const row = result.rows[0];
      if (!usable(row, digest)) return null;
      return {
        id: row.id,
        accountId: row.accountId,
        tokenDigest: row.tokenDigest,
        authEpoch: row.authEpoch,
        currentAuthEpoch: row.currentAuthEpoch,
        expiresAt: row.expiresAt.getTime(),
        consumed: false,
        revoked: false,
        lifecycle: "active",
        securityLocked: false,
      };
    },
    async resetAtomic(input: {
      requestId: string;
      accountId: string;
      expectedAuthEpoch: string;
      digest: Buffer;
      passwordHash: string;
      now: number;
    }): Promise<"reset" | "denied"> {
      if (
        !Buffer.isBuffer(input.digest) ||
        input.digest.length !== 32 ||
        !/^[0-9]+$/.test(input.expectedAuthEpoch) ||
        !input.passwordHash ||
        !Number.isSafeInteger(input.now) ||
        input.now < 0
      )
        return "denied";
      return database.transaction(async (tx) => {
        const hint = await tx.query<{ account_id: string }>(
          "SELECT account_id FROM public.password_recovery_tokens WHERE id=$1 AND token_digest=$2",
          [input.requestId, input.digest],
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
          `${select} WHERE t.id=$1 AND t.account_id=$2 FOR UPDATE OF t`,
          [input.requestId, input.accountId],
        );
        const row = locked.rows[0];
        if (!usable(row, input.digest, input.expectedAuthEpoch))
          return "denied";
        const consumed = await tx.query(
          `UPDATE public.password_recovery_tokens SET consumed_at=clock_timestamp()
           WHERE id=$1 AND account_id=$2 AND token_digest=$3 AND auth_epoch=$4
           AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
           RETURNING id`,
          [
            input.requestId,
            input.accountId,
            input.digest,
            input.expectedAuthEpoch,
          ],
        );
        if (consumed.rowCount !== 1) return "denied";
        const updated = await tx.query<{
          auth_epoch: string;
          revision: string;
        }>(
          `UPDATE public.accounts SET auth_epoch=auth_epoch+1,revision=revision+1,
           credential_reset_required=false WHERE id=$1 AND auth_epoch=$2 AND lifecycle='active'
           AND security_locked=false RETURNING auth_epoch::text,revision::text`,
          [input.accountId, input.expectedAuthEpoch],
        );
        if (updated.rows.length !== 1) throw new Error("RECOVERY_RESET_FAILED");
        const credential = await tx.query(
          "UPDATE public.credentials SET password_hash=$2,changed_at=clock_timestamp() WHERE account_id=$1 RETURNING account_id",
          [input.accountId, input.passwordHash],
        );
        if (credential.rowCount !== 1) throw new Error("RECOVERY_RESET_FAILED");
        await tx.query(
          "UPDATE public.sessions SET revoked_at=GREATEST(clock_timestamp(),created_at) WHERE account_id=$1 AND revoked_at IS NULL",
          [input.accountId],
        );
        await tx.query(
          `UPDATE public.password_recovery_tokens SET revoked_at=GREATEST(clock_timestamp(),created_at)
           WHERE account_id=$1 AND id<>$2 AND consumed_at IS NULL AND revoked_at IS NULL`,
          [input.accountId, input.requestId],
        );
        await securityNotice(
          tx,
          input.accountId,
          row.email,
          updated.rows[0]!.auth_epoch,
          input.requestId,
        );
        await tx.query(
          `INSERT INTO public.audit_events(actor_id,action,object_type,object_id,request_id,aggregate_revision,changed_fields)
           VALUES($1,'PASSWORD_RECOVERED','account',$1,$2,$3,ARRAY[]::text[])`,
          [
            input.accountId,
            currentRequestCorrelation(),
            updated.rows[0]!.revision,
          ],
        );
        return "reset";
      });
    },
  };
}
