import { test, expect, vi } from "vitest";
import { createOrderEditClient } from "../../apps/web/src/features/orders/edit-api.ts";
const id = "91000000-0000-4000-8000-000000000001";
const other = "91000000-0000-4000-8000-000000000002";
const input = {
  patient: { internal_reference: "Synthetic" },
  material_id: id,
  shade_id: id,
  requested_delivery_date: "2026-12-10",
  description: "Synthetic",
  teeth: [],
  file_ids: [],
};
const base = {
  order_id: id,
  expected_version_id: id,
  expected_revision: 2,
  confirmed_warnings: true,
};
const save = { ...base, action: "save", input, reason: "Synthetic" };
const resubmit = { ...base, action: "resubmit_correction" };
function client(reply) {
  const transport = vi.fn(async () => ({
    status: 200,
    json: async () => reply,
  }));
  return { api: createOrderEditClient(transport), transport };
}
test("save confirms only its order, next revision and a distinct version", async () => {
  const receipt = {
    kind: "updated",
    order_id: id,
    version_id: other,
    revision: 3,
    status: "accepted",
  };
  expect(
    await client(receipt).api.decide(save, new AbortController().signal),
  ).toEqual(receipt);
  for (const bad of [
    { order_id: other },
    { version_id: id },
    { revision: 2 },
  ]) {
    const { api, transport } = client({ ...receipt, ...bad });
    await expect(
      api.decide(save, new AbortController().signal),
    ).rejects.toThrow("ORDER_EDIT_REPLY_CONTRADICTORY");
    expect(transport).toHaveBeenCalledTimes(1);
  }
});
test("correction resend keeps the official version and returns pending", async () => {
  const receipt = {
    kind: "updated",
    order_id: id,
    version_id: id,
    revision: 3,
    status: "pending",
  };
  expect(
    await client(receipt).api.decide(resubmit, new AbortController().signal),
  ).toEqual(receipt);
  for (const bad of [{ version_id: other }, { status: "correction_requested" }])
    await expect(
      client({ ...receipt, ...bad }).api.decide(
        resubmit,
        new AbortController().signal,
      ),
    ).rejects.toThrow("ORDER_EDIT_REPLY_CONTRADICTORY");
});
