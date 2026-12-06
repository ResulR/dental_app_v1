import { expect, test } from "vitest";
import { appendModificationHistory } from "../../apps/web/src/features/orders/modification-history-page.ts";
const item = (id) => ({ id });
const order_id = "92000000-0000-4000-8000-000000000001";
test("modification history retains prior decisions and deduplicates overlap", () => {
  const first = {
    order_id,
    items: [item("a"), item("b")],
    next_before_request_id: "b",
  };
  const next = {
    order_id,
    items: [item("b"), item("c"), item("c")],
    next_before_request_id: "c",
  };
  expect(appendModificationHistory(first, next, "b")).toEqual({
    order_id,
    items: [item("a"), item("b"), item("c")],
    next_before_request_id: "c",
  });
  expect(
    appendModificationHistory(
      first,
      { ...next, next_before_request_id: "b" },
      "b",
    )?.next_before_request_id,
  ).toBeNull();
});
test("stale cursor cannot overwrite a fresher history", () => {
  const current = {
    order_id,
    items: [item("new")],
    next_before_request_id: "new",
  };
  expect(
    appendModificationHistory(
      current,
      { order_id, items: [item("old")], next_before_request_id: null },
      "stale",
    ),
  ).toBe(current);
  expect(
    appendModificationHistory(current, {
      order_id,
      items: [item("fresh")],
      next_before_request_id: null,
    }),
  ).toEqual({ order_id, items: [item("fresh")], next_before_request_id: null });
});

test("a delayed page for another order cannot enter a loaded history", () => {
  const current = {
    order_id,
    items: [item("kept")],
    next_before_request_id: "kept",
  };
  expect(
    appendModificationHistory(
      current,
      {
        order_id: "92000000-0000-4000-8000-000000000002",
        items: [item("foreign")],
        next_before_request_id: null,
      },
      "kept",
    ),
  ).toBe(current);
});
