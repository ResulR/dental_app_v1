// Keep only cursors, never privileged page data. Every navigation reloads the API.
export function nextPageHistory(previous: string[], currentAfter?: string) {
  return [...previous, currentAfter ?? ""];
}

export function previousPage(previous: string[]) {
  return {
    after: previous.at(-1) || undefined,
    history: previous.slice(0, -1),
  };
}
