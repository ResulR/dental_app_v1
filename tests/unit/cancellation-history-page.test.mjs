import { expect, test } from "vitest";
import { appendCancellationHistory } from "../../apps/web/src/features/orders/cancellation-history-page.ts";

const current = {
  order_id: "work-a",
  items: [{ id: "a" }, { id: "b" }],
  next_before_request_id: "b",
};
test("older cancellation decisions append without replacing the selected page", () => {
  const page = {
    order_id: "work-a",
    items: [{ id: "b" }, { id: "c" }, { id: "c" }],
    next_before_request_id: "c",
  };
  expect(
    appendCancellationHistory(current, page, "b")?.items.map((item) => item.id),
  ).toEqual(["a", "b", "c"]);
  expect(
    appendCancellationHistory(
      current,
      { ...page, next_before_request_id: "b" },
      "b",
    )?.next_before_request_id,
  ).toBeNull();
});
test("foreign or stale cancellation pages cannot replace authorized history", () => {
  const page = {
    order_id: "work-a",
    items: [{ id: "c" }],
    next_before_request_id: null,
  };
  expect(
    appendCancellationHistory(current, { ...page, order_id: "foreign" }, "b"),
  ).toBeNull();
  expect(appendCancellationHistory(current, page, "stale")).toBeNull();
  expect(appendCancellationHistory(null, page, "b")).toBeNull();
});
