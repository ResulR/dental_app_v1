import { timingSafeEqual } from "node:crypto";
import type { DatabaseExecutor } from "../../shared/database.js";
import { emailKey } from "../identity/index.js";
import type { createPrivateMailCodec } from "./private-mail-codec.js";
import type { createPrivateSecurityNoticeCodec } from "./private-security-notice-codec.js";

type Change = {
  id: string;
  account_id: string;
  old_email: string;
  old_email_key: string;
  proposed_email: string;
  proposed_email_key: string;
  token_digest: Buffer | null;
  expires_at: Date | null;
};
export function createPrivateClinicEmailChallengeAppender(
  codec: Pick<ReturnType<typeof createPrivateMailCodec>, "seal">,
  urls: { origin: string; landingUrl: string },
) {
  return async (
    tx: DatabaseExecutor,
    row: Change,
    challenge: { token: string; digest: Buffer; expiresAt: number },
  ) => {
    const current = await tx.query<{
      account_id: string;
      proposed_email: string;
      proposed_email_key: string;
      token_digest: Buffer;
      expires_at: Date;
      unexpired: boolean;
      decision: string;
    }>(
      `SELECT account_id,proposed_email,proposed_email_key,token_digest,expires_at,
    expires_at>clock_timestamp() AS unexpired,decision
    FROM public.clinic_email_changes WHERE id=$1 FOR UPDATE`,
      [row.id],
    );
    const found = current.rows[0];
    if (
      !found ||
      found.account_id !== row.account_id ||
      found.decision !== "approved" ||
      found.proposed_email !== row.proposed_email ||
      found.proposed_email_key !== row.proposed_email_key ||
      emailKey(found.proposed_email) !== found.proposed_email_key ||
      !found.unexpired ||
      found.expires_at.getTime() !== challenge.expiresAt ||
      !Buffer.isBuffer(found.token_digest) ||
      !Buffer.isBuffer(challenge.digest) ||
      found.token_digest.length !== 32 ||
      challenge.digest.length !== 32 ||
      !timingSafeEqual(found.token_digest, challenge.digest)
    )
      throw new Error("PRIVATE_CLINIC_EMAIL_FAILED");
    const envelope = codec.seal(
      {
        messageId: row.id,
        purpose: "email-change",
        expiresAt: challenge.expiresAt,
      },
      { recipient: found.proposed_email, token: challenge.token, ...urls },
    );
    const inserted = await tx.query(
      `INSERT INTO public.private_clinic_email_challenges
   (change_id,account_id,expires_at_ms,version,key_id,nonce,tag,ciphertext)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        row.id,
        row.account_id,
        challenge.expiresAt,
        envelope.version,
        envelope.keyId,
        Buffer.from(envelope.nonce, "base64url"),
        Buffer.from(envelope.tag, "base64url"),
        Buffer.from(envelope.ciphertext, "base64url"),
      ],
    );
    if (inserted.rowCount !== 1) throw new Error("PRIVATE_CLINIC_EMAIL_FAILED");
  };
}
export function createPrivateClinicEmailNoticeAppender(
  codec: Pick<ReturnType<typeof createPrivateSecurityNoticeCodec>, "seal">,
  origin: string,
) {
  return async (tx: DatabaseExecutor, row: Change, newEpoch: string) => {
    const current = await tx.query<{
      account_id: string;
      auth_epoch: string;
      email_original: string;
      email_key: string;
      consumed_at: Date | null;
      old_email: string;
      old_email_key: string;
    }>(
      `SELECT a.id AS account_id,a.auth_epoch::text,a.email_original,a.email_key,
     c.consumed_at,c.old_email,c.old_email_key
     FROM public.clinic_email_changes c JOIN public.accounts a ON a.id=c.account_id
     WHERE c.id=$1 FOR UPDATE OF c`,
      [row.id],
    );
    const found = current.rows[0];
    if (
      !found ||
      found.account_id !== row.account_id ||
      found.auth_epoch !== newEpoch ||
      !found.consumed_at ||
      found.old_email !== row.old_email ||
      found.old_email_key !== row.old_email_key ||
      emailKey(found.old_email) !== found.old_email_key ||
      found.email_original !== row.proposed_email ||
      found.email_key !== row.proposed_email_key
    )
      throw new Error("PRIVATE_CLINIC_EMAIL_NOTICE_FAILED");
    const envelope = codec.seal(
      { accountId: row.account_id, requestId: row.id, authEpoch: newEpoch },
      { recipient: found.old_email, origin, event: "email_changed" },
    );
    const inserted = await tx.query(
      `INSERT INTO public.private_clinic_email_notices
   (change_id,account_id,auth_epoch,version,key_id,nonce,tag,ciphertext)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        row.id,
        row.account_id,
        newEpoch,
        envelope.version,
        envelope.keyId,
        Buffer.from(envelope.nonce, "base64url"),
        Buffer.from(envelope.tag, "base64url"),
        Buffer.from(envelope.ciphertext, "base64url"),
      ],
    );
    if (inserted.rowCount !== 1)
      throw new Error("PRIVATE_CLINIC_EMAIL_NOTICE_FAILED");
  };
}
