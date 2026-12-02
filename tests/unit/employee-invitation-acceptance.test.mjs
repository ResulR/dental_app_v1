import { expect, test, vi } from "vitest";
import { createEmployeeInvitationAcceptanceRepository } from "../../apps/api/dist/modules/identity/index.js";

const accountId = "81000000-0000-4000-8000-000000000001";
const invitationId = "81000000-0000-4000-8000-000000000002";
const digest = Buffer.alloc(32, 17);
const command = {
  invitationId,
  accountId,
  expectedRevision: 1,
  digest,
  passwordHash: "synthetic-scrypt-hash",
  now: 1000,
};
function fixture(changeAfterHint) {
  const row = {
    id: invitationId,
    accountId,
    revision: "1",
    purpose: "employee",
    profile: "employee",
    lifecycle: "invited",
    securityLocked: false,
    resetRequired: false,
    targetEmail: "Person@EXAMPLE.INVALID",
    currentEmailKey: "Person@example.invalid",
    tokenDigest: digest,
    expiresAt: new Date("2030-01-01T00:00:00Z"),
    consumedAt: null,
    revokedAt: null,
    unexpired: true,
    hasCredential: false,
  };
  const query = vi.fn(async (sql) => {
    if (sql.includes("WHERE i.token_digest=$1")) return { rows: [row] };
    if (sql.startsWith("SELECT account_id FROM public.invitations")) {
      changeAfterHint?.(row);
      return { rows: [{ account_id: accountId }] };
    }
    if (sql.startsWith("SELECT id FROM public.accounts"))
      return { rows: [{ id: accountId }] };
    if (sql.includes("FOR UPDATE OF i")) return { rows: [row] };
    if (sql.startsWith("UPDATE public.invitations")) {
      row.consumedAt = new Date();
      return { rowCount: 1, rows: [{ id: invitationId }] };
    }
    if (sql.startsWith("INSERT INTO public.credentials"))
      return { rowCount: 1, rows: [{ account_id: accountId }] };
    if (sql.startsWith("UPDATE public.accounts")) {
      row.lifecycle = "active";
      return { rows: [{ revision: "2" }] };
    }
    if (sql.startsWith("INSERT INTO public.audit_events"))
      return { rowCount: 1, rows: [] };
    throw Error(`Unexpected SQL: ${sql}`);
  });
  const database = {
    query,
    transaction: vi.fn(async (work) => work({ query })),
  };
  return {
    row,
    query,
    database,
    repository: createEmployeeInvitationAcceptanceRepository(database),
  };
}
test("only an unconsumed employee invitation is discoverable and activates once with audit", async () => {
  const { repository, query, row } = fixture();
  expect(await repository.findByDigest(digest)).toMatchObject({
    id: invitationId,
    accountId,
    accountRevision: 1,
    consumed: false,
  });
  expect(await repository.activateAtomic(command)).toBe("activated");
  expect(await repository.activateAtomic(command)).toBe("denied");
  expect(await repository.findByDigest(digest)).toBeNull();
  expect(row.lifecycle).toBe("active");
  expect(
    query.mock.calls.filter(([sql]) =>
      sql.startsWith("INSERT INTO public.credentials"),
    ),
  ).toHaveLength(1);
  expect(
    query.mock.calls.filter(([sql]) =>
      sql.startsWith("INSERT INTO public.audit_events"),
    ),
  ).toHaveLength(1);
  expect(
    query.mock.calls.some(([sql]) => sql.includes("FOR UPDATE OF i")),
  ).toBe(true);
  expect(
    query.mock.calls.some(([sql]) =>
      sql.includes("expires_at>clock_timestamp()"),
    ),
  ).toBe(true);
});
test("revocation, expiry, changed email or revision after lookup deny before credential write", async () => {
  for (const change of [
    (row) => {
      row.revokedAt = new Date();
    },
    (row) => {
      row.unexpired = false;
    },
    (row) => {
      row.currentEmailKey = "foreign@example.invalid";
    },
    (row) => {
      row.revision = "2";
    },
    (row) => {
      row.securityLocked = true;
    },
  ]) {
    const { repository, query } = fixture(change);
    expect(await repository.activateAtomic(command)).toBe("denied");
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith("INSERT INTO public.credentials"),
      ),
    ).toBe(false);
  }
});
test("a foreign account or contradictory digest cannot consume the invitation", async () => {
  const { repository, query } = fixture();
  expect(
    await repository.activateAtomic({ ...command, accountId: invitationId }),
  ).toBe("denied");
  expect(
    await repository.activateAtomic({
      ...command,
      digest: Buffer.alloc(32, 99),
    }),
  ).toBe("denied");
  expect(
    query.mock.calls.some(([sql]) =>
      sql.startsWith("UPDATE public.invitations"),
    ),
  ).toBe(false);
});
