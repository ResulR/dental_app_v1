import { expect, test, vi } from "vitest";
import { createPrivateSecurityNoticeCodec } from "../../apps/api/src/modules/notifications/private-security-notice-codec.ts";
import { createPrivateRecoveryNoticeAppender } from "../../apps/api/src/modules/notifications/private-recovery-notice.repository.ts";
const accountId = "81000000-0000-4000-8000-000000000001",
  requestId = "81000000-0000-4000-8000-000000000002";
const email = "person@example.invalid",
  origin = "https://dental.invalid";
const context = { accountId, requestId, authEpoch: "4" };
test("notice encrypts recipient and binds reset identity, epoch and Albanian event", async () => {
  const codec = createPrivateSecurityNoticeCodec({
    keyId: "synthetic",
    key: Buffer.alloc(32, 7),
  });
  const envelope = codec.seal(context, {
    recipient: email,
    origin,
    event: "password_changed",
  });
  expect(JSON.stringify(envelope)).not.toContain(email);
  expect(codec.open(context, envelope)).toEqual({
    recipient: email,
    origin,
    event: "password_changed",
  });
  expect(() => codec.open({ ...context, authEpoch: "5" }, envelope)).toThrow(
    "PRIVATE_NOTICE_INVALID",
  );
  expect(() =>
    codec.open({ ...context, requestId: accountId }, envelope),
  ).toThrow("PRIVATE_NOTICE_INVALID");
  codec.close();
  expect(() => codec.open(context, envelope)).toThrow();
});
test("private notice persists only ciphertext for the consumed request and current account", async () => {
  const codec = createPrivateSecurityNoticeCodec({
    keyId: "synthetic",
    key: Buffer.alloc(32, 7),
  });
  const row = {
    account_id: accountId,
    auth_epoch: "4",
    token_epoch: "3",
    email_original: email,
    email_key: email,
    lifecycle: "active",
    security_locked: false,
    consumed_at: new Date(),
  };
  const query = vi.fn(async (sql) =>
    sql.startsWith("SELECT") ? { rows: [row] } : { rowCount: 1, rows: [] },
  );
  const append = createPrivateRecoveryNoticeAppender(codec, origin);
  await append({ query }, accountId, email, "4", requestId);
  const [sql, args] = query.mock.calls[1];
  expect(sql).toContain("INSERT INTO public.private_recovery_notice");
  expect(JSON.stringify(args)).not.toContain(email);
  expect(query).toHaveBeenCalledTimes(2);
  codec.close();
});
test("unconsumed, changed email, epoch or locked account never produces a notice", async () => {
  for (const patch of [
    { consumed_at: null },
    { email_original: "other@example.invalid" },
    { auth_epoch: "5" },
    { security_locked: true },
    { token_epoch: "2" },
  ]) {
    const codec = createPrivateSecurityNoticeCodec({
      keyId: "synthetic",
      key: Buffer.alloc(32, 7),
    });
    const query = vi.fn(async () => ({
      rows: [
        {
          account_id: accountId,
          auth_epoch: "4",
          token_epoch: "3",
          email_original: email,
          email_key: email,
          lifecycle: "active",
          security_locked: false,
          consumed_at: new Date(),
          ...patch,
        },
      ],
    }));
    await expect(
      createPrivateRecoveryNoticeAppender(codec, origin)(
        { query },
        accountId,
        email,
        "4",
        requestId,
      ),
    ).rejects.toThrow("PRIVATE_RECOVERY_NOTICE_FAILED");
    expect(query).toHaveBeenCalledTimes(1);
    codec.close();
  }
});
