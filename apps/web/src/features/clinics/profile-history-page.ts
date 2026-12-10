import type { ClinicContactHistory } from "@dental-lab/contracts";

export function appendClinicProfileHistory(
  previous: ClinicContactHistory,
  next: ClinicContactHistory,
  before: number,
): ClinicContactHistory | null {
  if (previous.next_before !== before) return previous;
  const known = new Map(previous.items.map((row) => [row.id, row]));
  const revisions = new Map(previous.items.map((row) => [row.revision, row.id]));
  const additional: ClinicContactHistory["items"] = [];
  for (const row of next.items) {
    const existing = known.get(row.id);
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(row)) return null;
      continue;
    }
    if (revisions.has(row.revision)) return null;
    known.set(row.id, row);
    revisions.set(row.revision, row.id);
    additional.push(row);
  }
  return {
    items: [...previous.items, ...additional],
    next_before: next.next_before === before ? null : next.next_before,
  };
}
