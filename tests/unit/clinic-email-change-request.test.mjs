import { expect, test, vi } from "vitest";
import { createClinicEmailChangeRequestRepository } from "../../apps/api/dist/modules/clinics/email-change-request.repository.js";

const identity = { accountId: "account-a", sessionId: "session-a" };
const actor = {
  accountId: "account-a",
  clinicId: "clinic-a",
  profile: "clinic",
};
const input = {
  clinicId: "clinic-a",
  newEmailOriginal: "New@EXAMPLE.invalid",
  newEmailKey: "New@example.invalid",
  expectedRevision: 4,
};
function fixture(overrides = {}) {
  const queries = [];
  const rows = {
    account: [
      {
        profile: "clinic",
        lifecycle: "active",
        security_locked: false,
        credential_reset_required: false,
        email_original: "Old@EXAMPLE.invalid",
        email_key: "Old@example.invalid",
      },
    ],
    session: [{ id: "session-a" }],
    clinic: [
      {
        revision: "4",
        account_id: "account-a",
        review_state: "approved",
        suspended: false,
      },
    ],
    pending: [],
    insert: [{ id: "change-a" }],
    update: [{ id: "clinic-a" }],
    ...overrides,
  };
  const tx = {
    query: vi.fn(async (sql, params) => {
      queries.push({ sql, params });
      const stage = /FROM public.accounts WHERE/.test(sql)
        ? "account"
        : /FROM public.sessions s/.test(sql)
          ? "session"
          : /FROM public.clinics/.test(sql)
            ? "clinic"
            : /FROM public.clinic_email_changes/.test(sql)
              ? "pending"
              : /INSERT INTO public.clinic_email_changes/.test(sql)
                ? "insert"
                : /UPDATE public.clinics/.test(sql)
                  ? "update"
                  : "audit";
      return { rows: rows[stage] ?? [], rowCount: (rows[stage] ?? []).length };
    }),
  };
  const database = { transaction: vi.fn((run) => run(tx)) };
  return {
    queries,
    database,
    repository: createClinicEmailChangeRequestRepository(database, identity),
  };
}
test("request rereads account, session, clinic and pending row before a single atomic write", async () => {
  const { queries, repository } = fixture();
  expect(await repository.createAtomic(actor, input)).toBe("created");
  expect(
    queries.map(
      (q) => q.sql.match(/(?:FROM|INTO|UPDATE) public\.([a-z_]+)/)?.[1],
    ),
  ).toEqual([
    "accounts",
    "sessions",
    "clinics",
    "clinic_email_changes",
    "clinic_email_changes",
    "clinics",
    "audit_events",
  ]);
  expect(queries[4].params).toEqual([
    "clinic-a",
    "account-a",
    "Old@EXAMPLE.invalid",
    "Old@example.invalid",
    "New@EXAMPLE.invalid",
    "New@example.invalid",
  ]);
  expect(
    queries.some((q) =>
      /UPDATE public.accounts|INSERT INTO public.private_/.test(q.sql),
    ),
  ).toBe(false);
});
test("foreign account or malformed canonical address is rejected before SQL", async () => {
  const { database, repository } = fixture();
  expect(
    await repository.createAtomic({ ...actor, accountId: "other" }, input),
  ).toBe("denied");
  expect(
    await repository.createAtomic(actor, {
      ...input,
      newEmailKey: "new@example.invalid",
    }),
  ).toBe("denied");
  expect(database.transaction).not.toHaveBeenCalled();
});
test.each([
  [{ account: [] }, "denied"],
  [{ account: [{ profile: "clinic", lifecycle: "suspended" }] }, "denied"],
  [{ session: [] }, "denied"],
  [{ clinic: [] }, "denied"],
  [
    {
      clinic: [
        {
          revision: "4",
          account_id: "other",
          review_state: "approved",
          suspended: false,
        },
      ],
    },
    "denied",
  ],
  [
    {
      clinic: [
        {
          revision: "5",
          account_id: "account-a",
          review_state: "approved",
          suspended: false,
        },
      ],
    },
    "conflict",
  ],
  [{ pending: [{ id: "open" }] }, "conflict"],
])(
  "revoked, foreign, stale or open request does not write: %#",
  async (patch, expected) => {
    const { queries, repository } = fixture(patch);
    expect(await repository.createAtomic(actor, input)).toBe(expected);
    expect(
      queries.some((q) =>
        /INSERT INTO public.clinic_email_changes/.test(q.sql),
      ),
    ).toBe(false);
  },
);
