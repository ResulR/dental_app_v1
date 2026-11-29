import { expect, test } from "vitest";
import {
  mergeNoticePage,
  noticeCursor,
} from "../../apps/web/src/features/notifications/notice-pagination.ts";
test("overlapping notice pages keep one entry and repeated cursors can be stopped", () => {
  const one = { id: "a" },
    two = { id: "b" };
  expect(mergeNoticePage([one], { items: [one, two] })).toEqual([one, two]);
  const cursor = {
    next_before_at: "2026-11-29T00:00:00Z",
    next_before_id: "a",
  };
  expect(noticeCursor(cursor)).toBe(noticeCursor({ ...cursor, items: [] }));
  expect(
    noticeCursor({ next_before_at: null, next_before_id: null }),
  ).toBeNull();
});
