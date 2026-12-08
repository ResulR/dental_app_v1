import type { OrderEditView } from "@dental-lab/contracts";

export function appendEditVersionPage(
  current: OrderEditView,
  incoming: OrderEditView,
  cursor: number,
): OrderEditView | null {
  if (current.next_before_version !== cursor) return null;
  if (
    incoming.order_id !== current.order_id ||
    incoming.current_version_id !== current.current_version_id ||
    incoming.version_id !== current.version_id ||
    incoming.revision !== current.revision ||
    incoming.next_before_version === cursor ||
    (incoming.next_before_version !== null &&
      incoming.next_before_version >= cursor) ||
    incoming.history.some((entry) => entry.version_number >= cursor)
  )
    return null;
  const known = new Set(current.history.map((entry) => entry.id));
  const additional = incoming.history.filter((entry) => {
    if (known.has(entry.id)) return false;
    known.add(entry.id);
    return true;
  });
  return {
    ...current,
    history: [...current.history, ...additional],
    next_before_version: incoming.next_before_version,
  };
}
