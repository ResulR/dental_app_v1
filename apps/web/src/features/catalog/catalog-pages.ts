import type {
  CatalogHistorySchema,
  CatalogImpactsSchema,
} from "@dental-lab/contracts";

type History = ReturnType<typeof CatalogHistorySchema.parse>;
type Impacts = ReturnType<typeof CatalogImpactsSchema.parse>;

export function appendCatalogHistory(
  previous: History,
  next: History,
  before: number,
): History | null {
  if (previous.next_before !== before) return previous;
  const known = new Map(previous.items.map((row) => [row.id, row]));
  const revisions = new Set(previous.items.map((row) => row.revision));
  const additional: History["items"] = [];
  for (const row of next.items) {
    const existing = known.get(row.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(row)) return null;
      continue;
    }
    if (revisions.has(row.revision)) return null;
    known.set(row.id, row);
    revisions.add(row.revision);
    additional.push(row);
  }
  return {
    items: [...previous.items, ...additional],
    next_before: next.next_before === before ? null : next.next_before,
  };
}

export function appendCatalogImpacts(
  previous: Impacts,
  next: Impacts,
  after: string,
): Impacts | null {
  if (previous.next_after !== after) return previous;
  const known = new Map(previous.items.map((row) => [row.id, row]));
  const additional: Impacts["items"] = [];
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
