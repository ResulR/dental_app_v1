import type { CancellationHistorySchema } from "@dental-lab/contracts";

type History = ReturnType<typeof CancellationHistorySchema.parse>;

export function appendCancellationHistory(
  current: History | null,
  incoming: History,
  cursor?: string,
): History | null {
  if (!cursor) return incoming;
  if (
    !current ||
    current.order_id !== incoming.order_id ||
    current.next_before_request_id !== cursor
  )
    return null;
  const known = new Set(current.items.map((item) => item.id));
  const additional = incoming.items.filter((item) => {
    if (known.has(item.id)) return false;
    known.add(item.id);
    return true;
  });
  return {
    ...current,
    items: [...current.items, ...additional],
    next_before_request_id:
      incoming.next_before_request_id === cursor
        ? null
        : incoming.next_before_request_id,
  };
}
