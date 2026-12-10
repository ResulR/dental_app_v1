import { expect, test } from "vitest";
import { appendOrderReviewPage } from "../../apps/web/src/features/orders/order-review-page.ts";
const row = (id, revision = 1) => ({ id, version_id: id, revision });
const page = (items, next_after) => ({ items, next_after });
test("review pagination retains the selected row and removes identical overlap", () => {
  const first = page([row("a"), row("b")], "b");
  expect(appendOrderReviewPage(first, page([row("b"), row("c"), row("c")], "c"), "b"))
    .toEqual(page([row("a"), row("b"), row("c")], "c"));
  expect(appendOrderReviewPage(first, page([row("c")], "b"), "b")?.next_after).toBeNull();
});
test("review pagination refuses contradictory versions and ignores stale cursors", () => {
  const first = page([row("a")], "a");
  expect(appendOrderReviewPage(first, page([row("a", 2)], null), "a")).toBeNull();
  expect(appendOrderReviewPage(first, page([row("b"), row("b", 2)], null), "a")).toBeNull();
  expect(appendOrderReviewPage(first, page([row("b")], null), "stale")).toBe(first);
});
