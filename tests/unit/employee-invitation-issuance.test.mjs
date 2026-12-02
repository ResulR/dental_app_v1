import { expect, test, vi } from "vitest";
import { createEmployeeInvitationIssuanceRepository } from "../../apps/api/dist/modules/identity/index.js";

const id = "81000000-0000-4000-8000-000000000001";
const actor = { accountId: id, sessionId: id, profile: "admin" };
const input = {
  emailOriginal: "person@example.invalid",
  emailKey: "person@example.invalid",
  profile: "employee",
  token: "synthetic-private-token",
  digest: Buffer.alloc(32, 9),
  expiresAt: 1924992000000,
};
function fixture(options = {}) {
  const mail = vi.fn(async () => {
    if (options.mailFails) throw Error("ENCRYPTION_FAILED");
  });
  const query = vi.fn(async (sql) => {
    if (sql.startsWith("SELECT id FROM public.accounts WHERE id=ANY"))
      return { rows: [{ id }] };
    if (sql.startsWith("LOCK TABLE")) return { rows: [] };
    if (sql.startsWith("SELECT s.id"))
      return { rows: options.revoked ? [] : [{ id }] };
    if (sql.includes("ARRAY(SELECT g.permission_code"))
      return {
        rows: [
          {
            id,
            profile: options.profile ?? "admin",
            lifecycle: "active",
            sessionValid: true,
            securityLocked: false,
            resetRequired: false,
            ownerCurrent: options.owner ?? false,
            grants: options.grants ?? ["employees.create"],
          },
        ],
      };
    if (sql.startsWith("SELECT id FROM public.accounts WHERE email_key"))
      return { rows: options.collision ? [{ id }] : [] };
    if (sql.startsWith("SELECT revision::text FROM public.accounts"))
      return { rows: options.active ? [] : [{ revision: "1" }] };
    if (sql.startsWith("UPDATE public.invitations"))
      return { rows: options.alreadyRevoked ? [] : [{ id }] };
    if (sql.startsWith("UPDATE public.accounts"))
      return { rows: [{ revision: "2" }] };
    return { rows: [], rowCount: 1 };
  });
  const database = { transaction: vi.fn(async (fn) => fn({ query })) };
  const repository = createEmployeeInvitationIssuanceRepository(
    database,
    mail,
    {
      origin: "https://dental.invalid",
      landingUrl: "https://dental.invalid/invite",
    },
  );
  return { repository, database, query, mail };
}
test("authorized issue persists invited account, token digest, encrypted intent and audit in one transaction", async () => {
  const { repository, database, query, mail } = fixture();
  expect(await repository.authorize(actor, "employees.create")).toBe(true);
  expect(await repository.issueAtomic(actor, input)).toBe("invited");
  const calls = query.mock.calls.map(([sql]) => sql);
  expect(
    calls.findIndex((sql) => sql.startsWith("INSERT INTO public.accounts")),
  ).toBeLessThan(
    calls.findIndex((sql) => sql.startsWith("INSERT INTO public.invitations")),
  );
  expect(mail).toHaveBeenCalledTimes(1);
  expect(mail.mock.calls[0][0]).toHaveProperty("query", query);
  expect(mail.mock.calls[0][1]).toMatchObject({ token: input.token });
  expect(calls.at(-1)).toContain("EMPLOYEE_INVITATION_ISSUED");
  expect(database.transaction).toHaveBeenCalledTimes(2);
  expect(calls.join(" ")).not.toContain("INSERT INTO public.account_grants");
  expect(calls.join(" ")).not.toContain("INSERT INTO public.credentials");
});
test("revoked session, removed grant, foreign profile and existing email deny issue", async () => {
  for (const options of [
    { revoked: true },
    { grants: [] },
    { profile: "employee" },
    { collision: true },
  ]) {
    const { repository, query, mail } = fixture(options);
    expect(await repository.issueAtomic(actor, input)).not.toBe("invited");
    expect(mail).not.toHaveBeenCalled();
    expect(
      query.mock.calls.some(([sql]) =>
        sql.startsWith("INSERT INTO public.invitations"),
      ),
    ).toBe(false);
  }
});
test("private mail failure prevents success and audit; revocation requires current rights and invited revision", async () => {
  const failed = fixture({ mailFails: true });
  await expect(failed.repository.issueAtomic(actor, input)).rejects.toThrow(
    "ENCRYPTION_FAILED",
  );
  expect(
    failed.query.mock.calls.some(([sql]) =>
      sql.includes("EMPLOYEE_INVITATION_ISSUED"),
    ),
  ).toBe(false);
  const valid = fixture();
  expect(
    await valid.repository.revokeAtomic(
      actor,
      "81000000-0000-4000-8000-000000000002",
      1,
    ),
  ).toBe("revoked");
  expect(
    valid.query.mock.calls.some(([sql]) =>
      sql.includes("EMPLOYEE_INVITATION_REVOKED"),
    ),
  ).toBe(true);
  for (const options of [
    { revoked: true },
    { grants: [] },
    { active: true },
    { alreadyRevoked: true },
  ]) {
    const denied = fixture(options);
    expect(
      await denied.repository.revokeAtomic(
        actor,
        "81000000-0000-4000-8000-000000000002",
        1,
      ),
    ).toBe("denied");
    expect(
      denied.query.mock.calls.some(([sql]) =>
        sql.includes("EMPLOYEE_INVITATION_REVOKED"),
      ),
    ).toBe(false);
  }
});
