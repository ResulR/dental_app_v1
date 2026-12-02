import { expect, test, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { createClinicEmailChangeTransactionsRepository } from "../../apps/api/dist/modules/clinics/email-change-transactions.repository.js";
import { createPrivateSecurityNoticeCodec } from "../../apps/api/dist/modules/notifications/private-security-notice-codec.js";
const id = "00000000-0000-4000-8000-000000000001",
  actor = { accountId: id, profile: "owner" },
  digest = Buffer.alloc(32, 7);
const row = {
  id,
  clinic_id: id,
  account_id: id,
  old_email: "old@example.invalid",
  old_email_key: "old@example.invalid",
  proposed_email: "new@example.invalid",
  proposed_email_key: "new@example.invalid",
  decision: "approved",
  revision: "2",
  token_digest: digest,
  expires_at: new Date(100000),
  consumed_at: null,
  revoked_at: null,
  unexpired: true,
  account_email: "old@example.invalid",
  account_key: "old@example.invalid",
  auth_epoch: "1",
  lifecycle: "active",
  security_locked: false,
  reset_required: false,
  clinic_account: id,
  review_state: "approved",
  suspended: false,
};
function fixture(patch = {}, opts = {}) {
  const calls = [];
  const tx = {
    query: vi.fn(async (sql, params) => {
      calls.push({ sql, params });
      if (
        sql.includes(
          "FROM public.clinic_email_changes WHERE id=$1 AND token_digest",
        )
      )
        return { rows: [{ account_id: id, clinic_id: id }] };
      if (sql.includes("FROM public.clinic_email_changes WHERE id=$1"))
        return { rows: [{ account_id: id, clinic_id: id }] };
      if (sql.includes("FROM public.sessions s"))
        return { rows: opts.revoked ? [] : [{ id }] };
      if (sql.includes("FROM public.accounts a WHERE a.id=$1"))
        return { rows: [{ profile: "owner", owner: true, managed: false }] };
      if (sql.includes("JOIN public.clinics k"))
        return { rows: [{ ...row, ...patch }] };
      if (sql.includes("UPDATE public.accounts SET email_original"))
        return { rows: [{ auth_epoch: "2" }] };
      if (sql.includes("UPDATE public.clinic_email_changes"))
        return { rowCount: 1 };
      return { rows: [{ id }], rowCount: 1 };
    }),
  };
  const db = { transaction: vi.fn(async (fn) => fn(tx)), query: tx.query };
  const challenge = vi.fn(async () => {}),
    notice = vi.fn(async () => {});
  return {
    calls,
    challenge,
    notice,
    repo: createClinicEmailChangeTransactionsRepository(
      db,
      { accountId: id, sessionId: id },
      challenge,
      notice,
    ),
  };
}
test("confirmation consumes once, changes account, revokes sessions and requires private notice before audit", async () => {
  const f = fixture();
  expect(
    await f.repo.activateAtomic({
      requestId: id,
      expectedRevision: 2,
      digest,
      now: 1000,
    }),
  ).toBe("activated");
  const steps = f.calls.map((x) => x.sql);
  expect(
    steps.findIndex((x) => x.includes("UPDATE public.sessions")),
  ).toBeGreaterThan(
    steps.findIndex((x) => x.includes("UPDATE public.accounts")),
  );
  expect(f.notice).toHaveBeenCalledOnce();
  expect(steps.at(-1)).toContain("INSERT INTO public.audit_events");
});
test.each([
  { consumed_at: new Date(1) },
  { revoked_at: new Date(1) },
  { unexpired: false },
  { clinic_account: "foreign" },
  { revision: "3" },
  { account_key: "foreign" },
])("stale or foreign confirmation refuses writes: %#", async (patch) => {
  const f = fixture(patch);
  const result = await f.repo.activateAtomic({
    requestId: id,
    expectedRevision: 2,
    digest,
    now: 1000,
  });
  expect(result).not.toBe("activated");
  expect(f.calls.some((x) => x.sql.includes("UPDATE public.accounts"))).toBe(
    false,
  );
  expect(f.notice).not.toHaveBeenCalled();
});
test("approval requires current owner session and private challenge; refusal has no challenge", async () => {
  const f = fixture({
    decision: "pending",
    revision: "1",
    token_digest: null,
    expires_at: null,
  });
  expect(
    await f.repo.decideAtomic(actor, id, {
      expectedRevision: 1,
      decision: "approved",
      challenge: { token: "x", digest, expiresAt: 100000 },
    }),
  ).toBe("approved");
  expect(f.challenge).toHaveBeenCalledOnce();
  const g = fixture(
    {
      decision: "pending",
      revision: "1",
      token_digest: null,
      expires_at: null,
    },
    { revoked: true },
  );
  expect(
    await g.repo.decideAtomic(actor, id, {
      expectedRevision: 1,
      decision: "refused",
    }),
  ).toBe("denied");
  expect(
    g.calls.some((x) => x.sql.includes("UPDATE public.clinic_email_changes")),
  ).toBe(false);
});
test("notice codec binds email-change separately from password recovery", () => {
  const key = randomBytes(32),
    context = { accountId: id, requestId: id, authEpoch: "2" };
  const email = createPrivateSecurityNoticeCodec(
    { keyId: "test", key },
    "email_changed",
  );
  const password = createPrivateSecurityNoticeCodec({ keyId: "test", key });
  const sealed = email.seal(context, {
    recipient: "old@example.invalid",
    origin: "https://example.invalid",
    event: "email_changed",
  });
  expect(email.open(context, sealed).event).toBe("email_changed");
  expect(() => password.open(context, sealed)).toThrow(
    "PRIVATE_NOTICE_INVALID",
  );
  expect(() =>
    email.seal(context, {
      recipient: "old@example.invalid",
      origin: "https://example.invalid",
      event: "password_changed",
    }),
  ).toThrow();
  email.close();
  password.close();
});
test("failed challenge prevents decision audit", async () => {
  const f = fixture({
    decision: "pending",
    revision: "1",
    token_digest: null,
    expires_at: null,
  });
  f.challenge.mockRejectedValueOnce(new Error("sealed insert failed"));
  await expect(
    f.repo.decideAtomic(actor, id, {
      expectedRevision: 1,
      decision: "approved",
      challenge: { token: "x", digest, expiresAt: 100000 },
    }),
  ).rejects.toThrow("sealed insert failed");
  expect(
    f.calls.some((x) => x.sql.includes("INSERT INTO public.audit_events")),
  ).toBe(false);
});
test("failed old-address notice prevents success and audit", async () => {
  const f = fixture();
  f.notice.mockRejectedValueOnce(new Error("sealed notice failed"));
  await expect(
    f.repo.activateAtomic({
      requestId: id,
      expectedRevision: 2,
      digest,
      now: 1000,
    }),
  ).rejects.toThrow("sealed notice failed");
  expect(
    f.calls.some((x) => x.sql.includes("INSERT INTO public.audit_events")),
  ).toBe(false);
});
