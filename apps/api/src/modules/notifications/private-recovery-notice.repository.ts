import type { DatabaseExecutor } from "../../shared/database.js";
import { emailKey } from "../identity/index.js";
import type { createPrivateSecurityNoticeCodec } from "./private-security-notice-codec.js";

// Called only inside the password reset transaction after credential/session updates.
export function createPrivateRecoveryNoticeAppender(
  codec: Pick<ReturnType<typeof createPrivateSecurityNoticeCodec>, "seal">,
  origin: string,
) {
  return async (
    tx: DatabaseExecutor,
    accountId: string,
    email: string,
    authEpoch: string,
    requestId: string,
  ): Promise<void> => {
    const result = await tx.query<{
      account_id: string;
      auth_epoch: string;
      email_original: string;
      email_key: string;
      lifecycle: string;
      security_locked: boolean;
      consumed_at: Date | null;
      token_epoch: string;
    }>(
      `SELECT a.id AS account_id,a.auth_epoch::text,a.email_original,a.email_key,
       a.lifecycle,a.security_locked,t.consumed_at,t.auth_epoch::text AS token_epoch
       FROM public.accounts a JOIN public.password_recovery_tokens t ON t.account_id=a.id
       WHERE a.id=$1 AND t.id=$2 FOR UPDATE OF t`,
      [accountId, requestId],
    );
    const row = result.rows[0];
    if (
      !row ||
      row.account_id !== accountId ||
      row.auth_epoch !== authEpoch ||
      !/^[0-9]+$/.test(authEpoch) ||
      !/^[0-9]+$/.test(row.token_epoch) ||
      BigInt(row.token_epoch) + 1n !== BigInt(authEpoch) ||
      row.email_original !== email ||
      emailKey(email) !== row.email_key ||
      row.lifecycle !== "active" ||
      row.security_locked ||
      row.consumed_at === null
    )
      throw new Error("PRIVATE_RECOVERY_NOTICE_FAILED");
    const envelope = codec.seal(
      { accountId, requestId, authEpoch },
      { recipient: email, origin, event: "password_changed" },
    );
    const inserted = await tx.query(
      `INSERT INTO public.private_recovery_notice(recovery_token_id,account_id,auth_epoch,version,key_id,nonce,tag,ciphertext)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        requestId,
        accountId,
        authEpoch,
        envelope.version,
        envelope.keyId,
        Buffer.from(envelope.nonce, "base64url"),
        Buffer.from(envelope.tag, "base64url"),
        Buffer.from(envelope.ciphertext, "base64url"),
      ],
    );
    if (inserted.rowCount !== 1)
      throw new Error("PRIVATE_RECOVERY_NOTICE_FAILED");
  };
}
