import type { ActionInboxPage } from "@dental-lab/contracts";

// Each page is authorized independently. Never retain earlier rows after a
// permission change, and never advance a cursor that did not move.
export function appendActionInboxPage(
  previous: ActionInboxPage,
  next: ActionInboxPage,
): ActionInboxPage {
  if (JSON.stringify(previous.permissions) !== JSON.stringify(next.permissions))
    return next;
  const seen = new Set(previous.items.map((item) => `${item.kind}:${item.id}`));
  const additional = next.items.filter((item) => {
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...next,
    items: [...previous.items, ...additional],
    next_after:
      JSON.stringify(previous.next_after) === JSON.stringify(next.next_after)
        ? null
        : next.next_after,
  };
}

// Only a verified decision for the exact queued request removes its row.
// Other actions on the same order, including a newer request, remain visible.
export function removeConfirmedAction(
  page: ActionInboxPage,
  kind: ActionInboxPage["items"][number]["kind"],
  id: string,
): ActionInboxPage {
  return {
    ...page,
    items: page.items.filter((item) => !(item.kind === kind && item.id === id)),
  };
}
