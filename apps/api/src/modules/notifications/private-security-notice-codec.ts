import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { emailKey } from "../identity/index.js";
import { accountSecurityEmail } from "./account-email.js";

type Context = { accountId: string; requestId: string; authEpoch: string };
type Payload = {
  recipient: string;
  origin: string;
  event: "password_changed" | "email_changed";
};
type Envelope = {
  version: 1;
  keyId: string;
  nonce: string;
  tag: string;
  ciphertext: string;
};
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function valid(context: Context, payload: Payload) {
  if (
    !uuid.test(context.accountId) ||
    !uuid.test(context.requestId) ||
    !/^[0-9]+$/.test(context.authEpoch) ||
    emailKey(payload.recipient) === null ||
    payload.recipient !== payload.recipient.trim() ||
    (payload.event !== "password_changed" && payload.event !== "email_changed")
  )
    throw new Error("PRIVATE_NOTICE_INVALID");
  accountSecurityEmail({ origin: payload.origin, event: payload.event });
}
function decode(value: string, length?: number) {
  const bytes = Buffer.from(value, "base64url");
  if (
    !/^[A-Za-z0-9_-]+$/.test(value) ||
    bytes.toString("base64url") !== value ||
    (length !== undefined && bytes.length !== length)
  )
    throw new Error("PRIVATE_NOTICE_INVALID");
  return bytes;
}
export function createPrivateSecurityNoticeCodec(
  config: {
    keyId: string;
    key: Uint8Array;
  },
  expectedEvent: "password_changed" | "email_changed" = "password_changed",
) {
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(config.keyId) ||
    !(config.key instanceof Uint8Array) ||
    config.key.byteLength !== 32
  )
    throw new Error("PRIVATE_NOTICE_KEY_INVALID");
  const key = Buffer.from(config.key);
  let closed = false;
  const aad = (context: Context) =>
    Buffer.from(
      JSON.stringify([
        "dental-lab/security-notice/v1",
        expectedEvent,
        config.keyId,
        context.accountId,
        context.requestId,
        context.authEpoch,
      ]),
    );
  return {
    seal(context: Context, payload: Payload): Envelope {
      if (closed) throw new Error("PRIVATE_NOTICE_UNAVAILABLE");
      valid(context, payload);
      if (payload.event !== expectedEvent)
        throw new Error("PRIVATE_NOTICE_INVALID");
      const plaintext = Buffer.from(JSON.stringify(payload));
      if (plaintext.length > 4096) throw new Error("PRIVATE_NOTICE_INVALID");
      const nonce = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", key, nonce);
      cipher.setAAD(aad(context));
      const ciphertext = Buffer.concat([
        cipher.update(plaintext),
        cipher.final(),
      ]);
      plaintext.fill(0);
      return {
        version: 1,
        keyId: config.keyId,
        nonce: nonce.toString("base64url"),
        tag: cipher.getAuthTag().toString("base64url"),
        ciphertext: ciphertext.toString("base64url"),
      };
    },
    open(context: Context, envelope: Envelope): Payload {
      try {
        if (closed || envelope.version !== 1 || envelope.keyId !== config.keyId)
          throw Error();
        const decipher = createDecipheriv(
          "aes-256-gcm",
          key,
          decode(envelope.nonce, 12),
        );
        decipher.setAAD(aad(context));
        decipher.setAuthTag(decode(envelope.tag, 16));
        const plain = Buffer.concat([
          decipher.update(decode(envelope.ciphertext)),
          decipher.final(),
        ]);
        const payload = JSON.parse(plain.toString()) as Payload;
        plain.fill(0);
        valid(context, payload);
        if (payload.event !== expectedEvent)
          throw new Error("PRIVATE_NOTICE_INVALID");
        return payload;
      } catch {
        throw new Error("PRIVATE_NOTICE_INVALID");
      }
    },
    close() {
      key.fill(0);
      closed = true;
    },
  };
}
