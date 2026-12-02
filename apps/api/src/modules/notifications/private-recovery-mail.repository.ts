import { timingSafeEqual } from "node:crypto";
import type { DatabaseExecutor } from "../../shared/database.js";
import { emailKey } from "../identity/index.js";
import type { createPrivateMailCodec } from "./private-mail-codec.js";

// Same transaction as the recovery token. Only ciphertext reaches this table.
export function createPrivateRecoveryMailAppender(
  codec: Pick<ReturnType<typeof createPrivateMailCodec>, "seal">,
  urls: { origin: string; landingUrl: string },
) {
  return async (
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
  ): Promise<void> => {
    const lookup = await tx.query<{
      account_id: string;
      auth_epoch: string;
      token_digest: Buffer;
      expires_at: Date;
      consumed_at: Date | null;
      revoked_at: Date | null;
      email_original: string;
      email_key: string;
      lifecycle: string;
      security_locked: boolean;
      unexpired: boolean;
    }>(
      `SELECT t.account_id,t.auth_epoch::text,t.token_digest,t.expires_at,t.consumed_at,t.revoked_at,
       a.email_original,a.email_key,a.lifecycle,a.security_locked,
       t.expires_at>clock_timestamp() AS unexpired
       FROM public.password_recovery_tokens t JOIN public.accounts a ON a.id=t.account_id
       WHERE t.id=$1 AND t.account_id=$2 FOR UPDATE OF t`,
      [input.messageId, input.accountId],
    );
    const row = lookup.rows[0];
    if (
      !row ||
      row.auth_epoch !== input.authEpoch ||
      !Buffer.isBuffer(input.digest) ||
      input.digest.length !== 32 ||
      !Buffer.isBuffer(row.token_digest) ||
      row.token_digest.length !== 32 ||
      !timingSafeEqual(row.token_digest, input.digest) ||
      row.expires_at.getTime() !== input.expiresAt ||
      !row.unexpired ||
      row.consumed_at ||
      row.revoked_at ||
      row.lifecycle !== "active" ||
      row.security_locked ||
      row.email_original !== input.email ||
      emailKey(row.email_original) !== row.email_key
    )
      throw new Error("PRIVATE_RECOVERY_MAIL_FAILED");
    const envelope = codec.seal(
      {
        messageId: input.messageId,
        purpose: "password-recovery",
        expiresAt: input.expiresAt,
      },
      { recipient: input.email, token: input.token, ...urls },
    );
    const inserted = await tx.query(
      `INSERT INTO public.private_recovery_mail(message_id,account_id,auth_epoch,expires_at_ms,version,key_id,nonce,tag,ciphertext)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        input.messageId,
        input.accountId,
        input.authEpoch,
        input.expiresAt,
        envelope.version,
        envelope.keyId,
        Buffer.from(envelope.nonce, "base64url"),
        Buffer.from(envelope.tag, "base64url"),
        Buffer.from(envelope.ciphertext, "base64url"),
      ],
    );
    if (inserted.rowCount !== 1)
      throw new Error("PRIVATE_RECOVERY_MAIL_FAILED");
  };
}

// Deliberately produces no envelope, recipient, token, SQL row or delivery intent.
export function createRecoveryUndeliverableExercise(
  codec: Pick<ReturnType<typeof createPrivateMailCodec>, "exercise">,
) {
  return (input: { messageId: string; expiresAt: number }): void => {
    codec.exercise({
      messageId: input.messageId,
      purpose: "password-recovery",
      expiresAt: input.expiresAt,
    });
  };
}
