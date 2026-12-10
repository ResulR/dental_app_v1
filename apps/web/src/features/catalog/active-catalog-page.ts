import type { ActiveCatalogPageSchema } from "@dental-lab/contracts";

type Page = ReturnType<typeof ActiveCatalogPageSchema.parse>;

export function appendActiveCatalogPage(
  previous: Page,
  next: Page,
  after: string,
): Page | null {
  if (previous.next_after !== after) return previous;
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
    next_after: next.next_after === after ? null : next.next_after,
  };
}
