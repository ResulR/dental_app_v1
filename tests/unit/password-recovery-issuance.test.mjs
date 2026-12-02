import { expect, test, vi } from "vitest";
import { createPasswordRecoveryIssuanceRepository } from "../../apps/api/dist/modules/identity/index.js";
import { createPrivateRecoveryMailAppender } from "../../apps/api/src/modules/notifications/private-recovery-mail.repository.ts";
const id = "81000000-0000-4000-8000-000000000001";
const digest = Buffer.alloc(32, 11);
const input = {
  emailKey: "person@example.invalid",
  token: "private-token",
  digest,
  expiresAt: 1924992000000,
};
function fixture(state = "active", fail = false) {
  const mail = vi.fn(async () => {
    if (fail) throw Error("MAIL_NOT_PERSISTED");
  });
  const query = vi.fn(async (sql, params) => {
    if (sql.startsWith("SELECT id,profile,lifecycle"))
      return {
        rows:
          state === "missing"
            ? []
            : [
                {
                  id,
                  profile: "clinic",
                  lifecycle: state,
                  security_locked: false,
                  email_original: "person@example.invalid",
                  email_key: input.emailKey,
                  auth_epoch: "2",
                },
              ],
      };
    if (sql.startsWith("INSERT INTO public.password_recovery_tokens"))
      return { rows: params[1] === null ? [] : [{ id }] };
    return { rows: [], rowCount: 1 };
  });
  const exercise = vi.fn();
  const db = { transaction: vi.fn(async (fn) => fn({ query })) };
  return {
    query,
    mail,
    exercise,
    repository: createPasswordRecoveryIssuanceRepository(db, mail, exercise),
  };
}
test("eligible account revokes old challenges and stores new digest with private intent in one transaction", async () => {
  const { query, mail, repository } = fixture();
  await repository.enqueueAtomic(input);
  const calls = query.mock.calls;
  expect(calls.some(([s]) => s.includes("FOR UPDATE"))).toBe(true);
  expect(
    calls.some(([s]) => s.startsWith("UPDATE public.password_recovery_tokens")),
  ).toBe(true);
  expect(
    calls.find(([s]) =>
      s.startsWith("INSERT INTO public.password_recovery_tokens"),
    )[1],
  ).toContain(digest);
  expect(mail).toHaveBeenCalledTimes(1);
  expect(mail.mock.calls[0][1]).toMatchObject({
    accountId: id,
    token: input.token,
    digest,
  });
  expect(calls.map(([s]) => s).join(" ")).not.toContain(input.token);
});
test("unknown or suspended account is a generic no-op; mail failure cannot confirm request", async () => {
  for (const state of ["missing", "suspended", "invited"]) {
    const { repository, query, mail, exercise } = fixture(state);
    expect(exercise).not.toHaveBeenCalled();
    await repository.enqueueAtomic(input);
    expect(mail).not.toHaveBeenCalled();
    expect(exercise).toHaveBeenCalledOnce();
    expect(
      query.mock.calls.filter(([s]) =>
        s.startsWith("INSERT INTO public.password_recovery_tokens"),
      ),
    ).toHaveLength(1);
    expect(
      query.mock.calls.find(([s]) =>
        s.startsWith("INSERT INTO public.password_recovery_tokens"),
      )[1][1],
    ).toBeNull();
  }
  const failed = fixture("active", true);
  await expect(failed.repository.enqueueAtomic(input)).rejects.toThrow(
    "MAIL_NOT_PERSISTED",
  );
});
test("private appender rejects contradictory durable proof before storing ciphertext", async () => {
  const seal = vi.fn(),
    query = vi.fn(async () => ({
      rows: [
        {
          account_id: id,
          auth_epoch: "2",
          token_digest: Buffer.alloc(32, 99),
          expires_at: new Date(input.expiresAt),
          consumed_at: null,
          revoked_at: null,
          email_original: "person@example.invalid",
          email_key: input.emailKey,
          lifecycle: "active",
          security_locked: false,
          unexpired: true,
        },
      ],
    }));
  const append = createPrivateRecoveryMailAppender(
    { seal },
    {
      origin: "https://dental.invalid",
      landingUrl: "https://dental.invalid/reset",
    },
  );
  await expect(
    append(
      { query },
      {
        messageId: id,
        accountId: id,
        authEpoch: "2",
        email: "person@example.invalid",
        token: input.token,
        digest,
        expiresAt: input.expiresAt,
      },
    ),
  ).rejects.toThrow("PRIVATE_RECOVERY_MAIL_FAILED");
  expect(seal).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
});
test("deterministic SQL shape for missing and eligible accounts, without durable dummy receipt", async () => {
  const eligible = fixture("active"),
    missing = fixture("missing");
  await eligible.repository.enqueueAtomic(input);
  await missing.repository.enqueueAtomic(input);
  const shape = ({ query }) =>
    query.mock.calls.map(([sql]) => sql.split(/\s+/).slice(0, 4).join(" "));
  expect(shape(missing)).toEqual(shape(eligible));
  expect(missing.query.mock.calls[1][1]).toEqual([null]);
  expect(missing.query.mock.calls[2][1][1]).toBeNull();
  expect(missing.mail).not.toHaveBeenCalled();
  expect(eligible.mail).toHaveBeenCalledOnce();
});
test("undeliverable adapter uses the private codec but persists no mail", async () => {
  const { createRecoveryUndeliverableExercise } =
    await import("../../apps/api/dist/modules/notifications/private-recovery-mail.repository.js");
  const { createPrivateMailCodec } =
    await import("../../apps/api/dist/modules/notifications/private-mail-codec.js");
  const { randomBytes } = await import("node:crypto");
  const codec = createPrivateMailCodec(
    { keyId: "synthetic", key: randomBytes(32) },
    () => 1000,
  );
  const exercise = createRecoveryUndeliverableExercise(codec);
  const missing = fixture("missing");
  const db = { transaction: async (run) => run({ query: missing.query }) };
  try {
    const repo = createPasswordRecoveryIssuanceRepository(
      db,
      missing.mail,
      exercise,
    );
    await repo.enqueueAtomic(input);
    expect(missing.mail).not.toHaveBeenCalled();
    expect(missing.query.mock.calls).toHaveLength(3);
  } finally {
    codec.close();
  }
});
