import { expect, test, vi } from "vitest";
import {
  createPasswordRecoveryService,
  createPasswordRecoveryIssuanceRepository,
} from "../../apps/api/dist/modules/identity/index.js";
const policy = { tokenLifetimeMs: 5000 };
test("malformed and unknown addresses take the same admission, token and SQL lookup path", async () => {
  const timeline = [];
  const query = vi.fn(async (sql, values) => {
    timeline.push("sql");
    if (sql.startsWith("SELECT")) {
      expect(sql).toContain("FOR UPDATE");
      expect(values).toHaveLength(1);
    }
    if (sql.startsWith("INSERT")) expect(values[1]).toBeNull();
    return { rows: [] };
  });
  const db = { transaction: async (fn) => fn({ query }) };
  const repo = createPasswordRecoveryIssuanceRepository(
    db,
    async () => {
      throw Error("UNEXPECTED_MAIL");
    },
    () => {
      timeline.push("cipher");
    },
  );
  const failures = vi.fn(),
    admit = vi.fn(async () => {
      timeline.push("admit");
      return true;
    });
  const service = createPasswordRecoveryService(
    {
      admit,
      enqueueAtomic: async (input) => {
        timeline.push("token");
        expect(input.digest).toHaveLength(32);
        await repo.enqueueAtomic(input);
      },
      findByDigest: async () => null,
      resetAtomic: async () => "denied",
      reportRequestFailure: failures,
    },
    policy,
    () => 1000,
  );
  for (const address of ["bad", "missing@example.invalid"]) {
    timeline.length = 0;
    expect(await service.request(address, "network")).toEqual({
      kind: "accepted",
    });
    expect(timeline).toEqual(["admit", "token", "sql", "sql", "sql", "cipher"]);
  }
  expect(query.mock.calls[0][1]).toEqual([""]);
  expect(query.mock.calls[3][1]).toEqual(["missing@example.invalid"]);
  expect(failures).not.toHaveBeenCalled();
});
test("storage failures do not expose account existence or SQL details in the public result", async () => {
  const report = vi.fn();
  const service = createPasswordRecoveryService(
    {
      admit: async () => true,
      enqueueAtomic: async () => {
        throw Error("private SQL account@example.invalid");
      },
      findByDigest: async () => null,
      resetAtomic: async () => "denied",
      reportRequestFailure: report,
    },
    policy,
    () => 1000,
  );
  expect(await service.request("account@example.invalid", "network")).toEqual({
    kind: "accepted",
  });
  expect(report).toHaveBeenCalledWith();
  expect(await service.request("bad", "network")).toEqual({ kind: "accepted" });
  expect(report).toHaveBeenCalledTimes(2);
});
