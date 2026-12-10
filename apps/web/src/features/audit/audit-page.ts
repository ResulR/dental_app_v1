import type { AuditLogPageSchema } from "@dental-lab/contracts";

type Page = ReturnType<typeof AuditLogPageSchema.parse>;
type Cursor = NonNullable<Page["next_before"]>;
const sameCursor = (a: Cursor | null, b: Cursor) =>
  a?.id === b.id && a.occurred_at === b.occurred_at;

export function appendAuditPage(
  previous: Page,
  next: Page,
  requested: Cursor,
): Page | null {
  if (!sameCursor(previous.next_before, requested)) return previous;
  const known = new Map(previous.items.map((row) => [row.id, row]));
  const additional: Page["items"] = [];
  for (const row of next.items) {
    const existing = known.get(row.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(row)) return null;
      continue;
    }
    known.set(row.id, row);
    additional.push(row);
  }
  return {
    items: [...previous.items, ...additional],
    next_before: sameCursor(next.next_before, requested) ? null : next.next_before,
  };
}
