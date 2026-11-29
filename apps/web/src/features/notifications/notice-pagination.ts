import type { InternalNoticePageSchema } from "@dental-lab/contracts";
type Page = ReturnType<typeof InternalNoticePageSchema.parse>;
export function mergeNoticePage(items: Page["items"], next: Page) {
  const seen = new Set(items.map((item) => item.id));
  return [...items, ...next.items.filter((item) => !seen.has(item.id))];
}
export function noticeCursor(page: Page) {
  return page.next_before_at && page.next_before_id
    ? `${page.next_before_at}:${page.next_before_id}`
    : null;
}

export function advanceNoticeCursor(visited: Set<string>, page: Page) {
  const cursor = noticeCursor(page);
  if (!cursor || visited.has(cursor)) return false;
  visited.add(cursor);
  return true;
}
