import { test, expect, vi } from "vitest";
import { createCancellationRequestService } from "../../apps/api/dist/modules/orders/index.js";
import { createOrderRequestClient } from "../../apps/web/src/features/orders/request-api.ts";
const id = "91000000-0000-4000-8000-000000000001";
const actor = { accountId: id, sessionId: id };
const row = {
  id,
  state: "rejected",
  requested_at: new Date("2026-01-01T10:00:00Z"),
  decided_at: new Date("2026-01-02T10:00:00Z"),
  decision_reason: "arsye",
  base_version_id: id,
  revision: "2",
};
function fixture({
  clinic = true,
  details = true,
  foreign = false,
  revoked = false,
} = {}) {
  const calls = [];
  const db = {
    transaction: async (fn) =>
      fn({
        query: async (sql, values) => {
          calls.push([sql, values]);
          if (sql.startsWith("SELECT a.profile"))
            return {
              rows: revoked
                ? []
                : [
                    {
                      profile: clinic ? "clinic" : "employee",
                      lifecycle: "active",
                      sessionValid: true,
                      securityLocked: false,
                      resetRequired: false,
                      ownerCurrent: true,
                      clinicId: clinic ? id : null,
                      clinicSuspended: false,
                      grants: details
                        ? ["orders.read_details", "orders.read_logistics"]
                        : ["orders.read_logistics"],
                    },
                  ],
            };
          if (
            sql.startsWith(
              "SELECT id FROM public.clinics WHERE account_id=$1 AND review_state",
            )
          )
            return { rows: [{ id }] };
          if (sql.startsWith("SELECT id FROM public.orders WHERE"))
            return { rows: foreign ? [] : [{ id }] };
          if (
            sql.includes(
              "FROM public.order_requests WHERE order_id=$1 AND kind='cancellation'",
            )
          )
            return { rows: [row] };
          return { rows: [] };
        },
      }),
  };
  return { service: createCancellationRequestService(db), calls };
}
test("history returns only the authorized order and no write", async () => {
  const { service, calls } = fixture();
  const result = await service.history(actor, { order_id: id });
  expect(result.kind).toBe("result");
  expect(result.result.order_id).toBe(id);
  expect(result.result.items[0].state).toBe("rejected");
  expect(result.result.items[0].decided_at).toBe("2026-01-02T10:00:00.000Z");
  expect(calls.some(([sql]) => /INSERT|UPDATE|DELETE/.test(sql))).toBe(false);
});
test("history denies foreign order, revoked actor and logistics-only laboratory", async () => {
  for (const patch of [
    { foreign: true },
    { revoked: true },
    { clinic: false, details: false },
  ]) {
    const { service, calls } = fixture(patch);
    expect((await service.history(actor, { order_id: id })).kind).toBe(
      "denied",
    );
    expect(
      calls.some(([sql]) =>
        sql.includes(
          "FROM public.order_requests WHERE order_id=$1 AND kind='cancellation'",
        ),
      ),
    ).toBe(false);
  }
});
test("client rejects a foreign receipt and does not retry", async () => {
  const transport = vi.fn(async () => ({
    status: 200,
    json: async () => ({
      order_id: id,
      items: [
        {
          ...row,
          revision: 2,
          requested_at: row.requested_at.toISOString(),
          decided_at: row.decided_at.toISOString(),
        },
      ],
      next_before_request_id: null,
    }),
  }));
  const client = createOrderRequestClient(transport);
  expect(
    (await client.history(id, new AbortController().signal)).items,
  ).toHaveLength(1);
  expect(transport).toHaveBeenCalledTimes(1);
  const foreign = createOrderRequestClient(
    vi.fn(async () => ({
      status: 200,
      json: async () => ({
        order_id: "91000000-0000-4000-8000-000000000002",
        items: [],
        next_before_request_id: null,
      }),
    })),
  );
  await expect(
    foreign.history(id, new AbortController().signal),
  ).rejects.toThrow("CANCELLATION_HISTORY_SCOPE_CHANGED");
});
