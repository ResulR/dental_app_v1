import { test, expect } from "vitest";
import { confirmsLifecycleUpdate } from "../../apps/web/src/features/orders/lifecycle-receipt.ts";
const id = "91000000-0000-4000-8000-000000000001";
const version = "91000000-0000-4000-8000-000000000002";
const command = {
  order_id: id,
  expected_version_id: version,
  expected_revision: 4,
  action: "deliver",
  confirmed: true,
  mode: "clinic_pickup",
};
const receipt = {
  kind: "updated",
  order_id: id,
  version_id: version,
  revision: 5,
  status: "delivered",
};
test("individual delivery accepts only its exact order, next revision and delivered status", () => {
  expect(confirmsLifecycleUpdate(command, receipt)).toBe(true);
  for (const mismatch of [
    { order_id: version },
    { version_id: id },
    { revision: 4 },
    { revision: 6 },
    { status: "completed" },
  ]) expect(confirmsLifecycleUpdate(command, { ...receipt, ...mismatch })).toBe(false);
  expect(confirmsLifecycleUpdate(command, { kind: "conflict" })).toBe(false);
});
test("other lifecycle actions cannot masquerade as delivery", () => {
  expect(confirmsLifecycleUpdate({ ...command, action: "complete" }, receipt)).toBe(false);
  expect(confirmsLifecycleUpdate({ ...command, action: "complete" }, { ...receipt, status: "completed" })).toBe(true);
});
