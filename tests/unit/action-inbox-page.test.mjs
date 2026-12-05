import { test, expect } from "vitest";
import {
  appendActionInboxPage,
  removeConfirmedAction,
} from "../../apps/web/src/features/orders/action-inbox-page.ts";
const row = (id, revision = 1) => ({ kind: "retouch", id, revision });
const page = (items, next_after, permissions = ["orders.read_details"]) => ({
  items,
  next_after,
  permissions,
});
test("older action pages retain earlier actions without overlapping duplicates", () => {
  const first = page([row("a"), row("b")], { id: "b" });
  expect(
    appendActionInboxPage(first, page([row("b", 2), row("c")], null)),
  ).toEqual(page([row("a"), row("b"), row("c")], null));
});
test("changed permissions discard earlier actions and repeated cursor stops pagination", () => {
  const first = page([row("a")], { id: "a" });
  expect(appendActionInboxPage(first, page([row("c")], null, []))).toEqual(
    page([row("c")], null, []),
  );
  expect(
    appendActionInboxPage(first, page([row("a")], { id: "a" })).next_after,
  ).toBeNull();
});

test("a repeated action inside an incoming page appears once", () => {
  const first = page([row("a")], { id: "a" });
  expect(
    appendActionInboxPage(first, page([row("b"), row("b", 2)], null)).items,
  ).toEqual([row("a"), row("b")]);
});

test("a confirmed modification or cancellation removes only the exact action", () => {
  const rows = [
    { kind: "modification", id: "m1", order_id: "o1" },
    { kind: "cancellation", id: "c1", order_id: "o1" },
    { kind: "modification", id: "m2", order_id: "o2" },
  ];
  const original = page(rows, null);
  expect(removeConfirmedAction(original, "modification", "m1").items).toEqual(
    rows.slice(1),
  );
  expect(removeConfirmedAction(original, "cancellation", "m1").items).toEqual(
    rows,
  );
  expect(original.items).toEqual(rows);
});
