import { expect, test } from "vitest";
import { appendClinicProfileHistory } from "../../apps/web/src/features/clinics/profile-history-page.ts";
const row = (id, revision, value = "A") => ({ id, revision, value });
const page = (items, next_before) => ({ items, next_before });
test("clinic history retains prior versions and deduplicates overlap", () => {
  const first = page([row("a", 5), row("b", 4)], 4);
  expect(appendClinicProfileHistory(first, page([row("b", 4), row("c", 3), row("c", 3)], 3), 4))
    .toEqual(page([row("a", 5), row("b", 4), row("c", 3)], 3));
  expect(appendClinicProfileHistory(first, page([row("c", 3)], 4), 4)?.next_before).toBeNull();
});
test("clinic history rejects contradictory revisions and ignores stale cursors", () => {
  const first = page([row("a", 5)], 5);
  expect(appendClinicProfileHistory(first, page([row("a", 5, "B")], null), 5)).toBeNull();
  expect(appendClinicProfileHistory(first, page([row("b", 5)], null), 5)).toBeNull();
  expect(appendClinicProfileHistory(first, page([row("b", 4), row("c", 4)], null), 5)).toBeNull();
  expect(appendClinicProfileHistory(first, page([row("b", 4)], null), 3)).toBe(first);
});
