import { test, expect } from "vitest";
import { appendAuditPage } from "../../apps/web/src/features/audit/audit-page.ts";
const cursor = (id) => ({ id, occurred_at: "2026-12-10T10:00:00Z" });
const row = (id, action = "CREATE") => ({ id, action });
const page = (items, next_before) => ({ items, next_before });
test("older audit pages retain events and skip identical overlap", () => {
  const first = page([row("a"), row("b")], cursor("b"));
  expect(appendAuditPage(first, page([row("b"), row("c"), row("c")], cursor("c")), cursor("b")))
    .toEqual(page([row("a"), row("b"), row("c")], cursor("c")));
  expect(appendAuditPage(first, page([row("c")], cursor("b")), cursor("b"))?.next_before).toBeNull();
});
test("audit pages reject contradictory events and ignore stale cursors", () => {
  const first = page([row("a")], cursor("a"));
  expect(appendAuditPage(first, page([row("a", "DELETE")], null), cursor("a"))).toBeNull();
  expect(appendAuditPage(first, page([row("b"), row("b", "DELETE")], null), cursor("a"))).toBeNull();
  expect(appendAuditPage(first, page([row("b")], null), cursor("other"))).toBe(first);
});
