import { expect, test } from "vitest";
import { appendCatalogHistory, appendCatalogImpacts } from "../../apps/web/src/features/catalog/catalog-pages.ts";
const row = (id, revision = 1, value = "A") => ({ id, revision, value });
const history = (items, next_before) => ({ items, next_before });
const impacts = (items, next_after) => ({ items, next_after });
test("catalog history retains earlier pages and rejects revision contradictions", () => {
  const first = history([row("a", 5), row("b", 4)], 4);
  expect(appendCatalogHistory(first, history([row("b", 4), row("c", 3), row("c", 3)], 3), 4))
    .toEqual(history([row("a", 5), row("b", 4), row("c", 3)], 3));
  expect(appendCatalogHistory(first, history([row("c", 4)], null), 4)).toBeNull();
  expect(appendCatalogHistory(first, history([row("c", 3)], 4), 4)?.next_before).toBeNull();
  expect(appendCatalogHistory(first, history([row("c", 3)], null), 2)).toBe(first);
});
test("catalog impacts retain affected works and refuse changed overlaps", () => {
  const first = impacts([row("a")], "a");
  expect(appendCatalogImpacts(first, impacts([row("a"), row("b"), row("b")], "b"), "a"))
    .toEqual(impacts([row("a"), row("b")], "b"));
  expect(appendCatalogImpacts(first, impacts([row("a", 2)], null), "a")).toBeNull();
  expect(appendCatalogImpacts(first, impacts([row("b")], "a"), "a")?.next_after).toBeNull();
  expect(appendCatalogImpacts(first, impacts([row("b")], null), "other")).toBe(first);
});
