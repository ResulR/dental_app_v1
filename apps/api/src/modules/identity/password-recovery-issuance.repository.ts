import { randomUUID } from "node:crypto";
import type {
  createApplicationDatabase,
  DatabaseExecutor,
} from "../../shared/database.js";
import { emailKey } from "./authentication.service.js";

type Database = Pick<
  ReturnType<typeof createApplicationDatabase>,
  "transaction"
>;
type Row = {
  id: string;
  profile: string;
  lifecycle: string;
  security_locked: boolean;
  email_original: string;
  email_key: string;
  auth_epoch: string;
};
// The caller injects a trusted, same-transaction encrypted mail appender.
// No runtime route, policy, key, URL or sender is installed here.
export function createPasswordRecoveryIssuanceRepository(
  database: Database,
  appendPrivateMail: (
    tx: DatabaseExecutor,
    input: {
      messageId: string;
      accountId: string;
      authEpoch: string;
      email: string;
      token: string;
      digest: Buffer;
      expiresAt: number;
    },
  ) => Promise<void>,
  // Required private codec work for an absent/ineligible account. Must never
  // return an envelope or persist a recipient, token, or synthetic account.
  exerciseUndeliverable: (input: {
    messageId: string;
    expiresAt: number;
  }) => void,
) {
  return {
    async enqueueAtomic(input: {
      emailKey: string | null;
      token: string;
      digest: Buffer;
      expiresAt: number;
    }): Promise<void> {
      if (
        (input.emailKey !== null &&
          emailKey(input.emailKey) !== input.emailKey) ||
        !Buffer.isBuffer(input.digest) ||
        input.digest.length !== 32 ||
        !Number.isSafeInteger(input.expiresAt) ||
        !Number.isFinite(new Date(input.expiresAt).getTime())
      )
        throw new Error("RECOVERY_REQUEST_INVALID");
      await database.transaction(async (tx) => {
        const account = await tx.query<Row>(
          `SELECT id,profile,lifecycle,security_locked,email_original,email_key,auth_epoch::text
           FROM public.accounts WHERE email_key=$1 FOR UPDATE`,
          [input.emailKey ?? ""],
        );
        const row = account.rows[0];
        const eligible =
          !!row &&
          row.lifecycle === "active" &&
          !row.security_locked &&
          row.email_key === input.emailKey &&
          emailKey(row.email_original) === row.email_key &&
          /^[0-9]+$/.test(row.auth_epoch);
        // A NULL account ID keeps these statements read/write-shaped without
        // touching any real account or leaving a dummy token in durable storage.
        const accountId = eligible ? row.id : null;
        const messageId = randomUUID();
        await tx.query(
          `UPDATE public.password_recovery_tokens SET revoked_at=GREATEST(clock_timestamp(),created_at)
           WHERE account_id=$1 AND consumed_at IS NULL AND revoked_at IS NULL`,
          [accountId],
        );
        const inserted = await tx.query(
          `INSERT INTO public.password_recovery_tokens(id,account_id,token_digest,auth_epoch,expires_at)
           SELECT $1,$2,$3,$4,$5 WHERE $2::uuid IS NOT NULL
           AND $5::timestamptz>clock_timestamp() RETURNING id`,
          [
            messageId,
            accountId,
            input.digest,
            eligible ? row.auth_epoch : null,
            new Date(input.expiresAt),
          ],
        );
        if (!eligible) {
          if (inserted.rows.length !== 0)
            throw new Error("RECOVERY_REQUEST_INCONSISTENT");
          exerciseUndeliverable({ messageId, expiresAt: input.expiresAt });
          return;
        }
        if (inserted.rows.length !== 1)
          throw new Error("RECOVERY_REQUEST_EXPIRED");
        await appendPrivateMail(tx, {
          messageId,
          accountId: row.id,
          authEpoch: row.auth_epoch,
          email: row.email_original,
          token: input.token,
          digest: input.digest,
          expiresAt: input.expiresAt,
        });
      });
    },
  };
}
