import { test, expect } from "vitest";
import { confirmsOrderDecision } from "../../apps/web/src/features/orders/decision-receipt.ts";

const expected = {
  id: "92000000-0000-4000-8000-000000000001",
  version_id: "92000000-0000-4000-8000-000000000002",
  revision: 5,
};
const receipt = {
  kind: "updated",
  order_id: expected.id,
  version_id: expected.version_id,
  revision: 6,
  status: "manufacturing",
};

test("manufacturing receipt is bound to the reviewed order and official version", () => {
  expect(confirmsOrderDecision(receipt, "start_manufacturing", expected)).toBe(
    true,
  );
  expect(
    confirmsOrderDecision(
      { ...receipt, order_id: "other" },
      "start_manufacturing",
      expected,
    ),
  ).toBe(false);
  expect(
    confirmsOrderDecision(
      { ...receipt, version_id: "other" },
      "start_manufacturing",
      expected,
    ),
  ).toBe(false);
  expect(
    confirmsOrderDecision(
      { ...receipt, revision: 5 },
      "start_manufacturing",
      expected,
    ),
  ).toBe(false);
  expect(
    confirmsOrderDecision(
      { ...receipt, status: "accepted" },
      "start_manufacturing",
      expected,
    ),
  ).toBe(false);
  expect(
    confirmsOrderDecision(
      { kind: "conflict" },
      "start_manufacturing",
      expected,
    ),
  ).toBe(false);
  expect(
    confirmsOrderDecision(
      { ...receipt, status: "accepted" },
      "accept",
      expected,
    ),
  ).toBe(true);
});
