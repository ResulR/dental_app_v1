import { expect, test } from "vitest";
import { appendActiveCatalogPage } from "../../apps/web/src/features/catalog/active-catalog-page.ts";
const row = (id, revision = 1) => ({
  id,
  kind: "material",
  label: id,
  revision,
});
const page = (items, next_after) => ({ items, next_after });
test("active catalog retains pages and skips identical overlap", () => {
  const first = page([row("a")], "a");
  expect(
    appendActiveCatalogPage(
      first,
      page([row("a"), row("b"), row("b")], "b"),
      "a",
    ),
  ).toEqual(page([row("a"), row("b")], "b"));
  expect(
    appendActiveCatalogPage(first, page([row("b")], "a"), "a")?.next_after,
  ).toBeNull();
});
test("active catalog rejects contradictory revision and stale cursor", () => {
  const first = page([row("a")], "a");
  expect(
    appendActiveCatalogPage(first, page([row("a", 2)], null), "a"),
  ).toBeNull();
  expect(appendActiveCatalogPage(first, page([row("b")], null), "old")).toBe(
    first,
  );
});

test("form catalog refresh must reject a renamed reference across pages", () => {
  const first = page([row("a")], "a");
  expect(
    appendActiveCatalogPage(
      first,
      page([{ ...row("a"), label: "new" }], null),
      "a",
    ),
  ).toBeNull();
  expect(first.items).toEqual([row("a")]);
});
