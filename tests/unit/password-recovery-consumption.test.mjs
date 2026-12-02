import { expect, test, vi } from "vitest";
import { createPasswordRecoveryConsumptionRepository } from "../../apps/api/dist/modules/identity/index.js";
const accountId = "81000000-0000-4000-8000-000000000001";
const requestId = "81000000-0000-4000-8000-000000000002";
const digest = Buffer.alloc(32, 11);
const command = {
  requestId,
  accountId,
  expectedAuthEpoch: "3",
  digest,
  passwordHash: "synthetic-hash",
  now: 1000,
};
function fixture(changeAfterHint, noticeFails = false) {
  const row = {
    id: requestId,
    accountId,
    tokenDigest: digest,
    authEpoch: "3",
    currentAuthEpoch: "3",
    expiresAt: new Date("2030-01-01T00:00:00Z"),
    consumedAt: null,
    revokedAt: null,
    lifecycle: "active",
    securityLocked: false,
    email: "private@example.invalid",
    unexpired: true,
  };
  const query = vi.fn(async (sql) => {
    if (sql.includes("WHERE t.token_digest=$1")) return { rows: [row] };
    if (
      sql.startsWith("SELECT account_id FROM public.password_recovery_tokens")
    ) {
      changeAfterHint?.(row);
      return { rows: [{ account_id: accountId }] };
    }
    if (sql.startsWith("SELECT id FROM public.accounts"))
      return { rows: [{ id: accountId }] };
    if (sql.includes("FOR UPDATE OF t")) return { rows: [row] };
    if (sql.startsWith("UPDATE public.password_recovery_tokens SET consumed")) {
      row.consumedAt = new Date();
      return { rowCount: 1, rows: [{ id: requestId }] };
    }
    if (sql.startsWith("UPDATE public.accounts")) {
      row.currentAuthEpoch = "4";
      return { rows: [{ auth_epoch: "4", revision: "2" }] };
    }
    if (sql.startsWith("UPDATE public.credentials"))
      return { rowCount: 1, rows: [{ account_id: accountId }] };
    if (
      sql.startsWith("UPDATE public.sessions") ||
      sql.startsWith("UPDATE public.password_recovery_tokens SET revoked")
    )
      return { rowCount: 1, rows: [] };
    if (sql.startsWith("INSERT INTO public.audit_events"))
      return { rowCount: 1, rows: [] };
    throw Error(`Unexpected SQL ${sql}`);
  });
  const notice = vi.fn(async () => {
    if (noticeFails) throw Error("NOTICE_UNAVAILABLE");
  });
  const db = { query, transaction: vi.fn(async (fn) => fn({ query })) };
  return {
    row,
    query,
    notice,
    repository: createPasswordRecoveryConsumptionRepository(db, notice),
  };
}
test("one reset consumes token, changes hash, revokes sessions and other tokens, persists notice and audit", async () => {
  const { repository, query, notice } = fixture();
  expect(await repository.findByDigest(digest)).toMatchObject({
    accountId,
    authEpoch: "3",
  });
  expect(await repository.resetAtomic(command)).toBe("reset");
  expect(await repository.resetAtomic(command)).toBe("denied");
  expect(await repository.findByDigest(digest)).toBeNull();
  const sql = query.mock.calls.map(([s]) => s).join(" ");
  expect(sql).toContain("FOR UPDATE OF t");
  expect(sql).toContain("expires_at>clock_timestamp()");
  expect(sql).toContain("UPDATE public.sessions SET revoked_at");
  expect(sql).toContain("id<>$2");
  expect(notice).toHaveBeenCalledTimes(1);
  expect(notice.mock.calls[0].slice(1)).toEqual([
    accountId,
    "private@example.invalid",
    "4",
    requestId,
  ]);
  expect(
    query.mock.calls.findIndex(([sql]) => sql.includes("PASSWORD_RECOVERED")),
  ).toBeGreaterThan(
    query.mock.calls.findIndex(([sql]) =>
      sql.startsWith("UPDATE public.sessions"),
    ),
  );
  expect(sql).toContain("PASSWORD_RECOVERED");
  expect(sql).not.toContain("lifecycle='active',");
});
test("revoked, expired, suspended, locked and stale epoch deny without credential mutation", async () => {
  for (const change of [
    (r) => {
      r.revokedAt = new Date();
    },
    (r) => {
      r.unexpired = false;
    },
    (r) => {
      r.lifecycle = "suspended";
    },
    (r) => {
      r.securityLocked = true;
    },
    (r) => {
      r.currentAuthEpoch = "4";
    },
  ]) {
    const { repository, query } = fixture(change);
    expect(await repository.resetAtomic(command)).toBe("denied");
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith("UPDATE public.credentials"),
      ),
    ).toBe(false);
  }
});
test("foreign account, digest contradiction and failed private notice cannot confirm reset", async () => {
  const { repository, query } = fixture();
  expect(
    await repository.resetAtomic({ ...command, accountId: requestId }),
  ).toBe("denied");
  expect(
    await repository.resetAtomic({ ...command, digest: Buffer.alloc(32, 99) }),
  ).toBe("denied");
  expect(
    query.mock.calls.some(([sql]) => sql.startsWith("UPDATE public.accounts")),
  ).toBe(false);
  const failed = fixture(undefined, true);
  await expect(failed.repository.resetAtomic(command)).rejects.toThrow(
    "NOTICE_UNAVAILABLE",
  );
  expect(
    failed.query.mock.calls.some(([sql]) => sql.includes("PASSWORD_RECOVERED")),
  ).toBe(false);
});
