import { expect, test } from "vitest";
import { appendEditVersionPage } from "../../apps/web/src/features/orders/edit-version-page.ts";

const entry = (number) => ({ id: `version-${number}`, version_number: number });
const current = {
  order_id: "work-a",
  current_version_id: "version-5",
  version_id: "version-4",
  revision: 9,
  history: [entry(5), entry(4)],
  next_before_version: 4,
};
test("older versions remain accessible with the selected snapshot", () => {
  const page = {
    ...current,
    history: [entry(3), entry(2)],
    next_before_version: 2,
  };
  const merged = appendEditVersionPage(current, page, 4);
  expect(merged?.history.map((item) => item.version_number)).toEqual([
    5, 4, 3, 2,
  ]);
  expect(merged?.version_id).toBe("version-4");
  expect(merged?.next_before_version).toBe(2);
});
test("foreign, changed and nonprogressing version pages are refused", () => {
  const page = { ...current, history: [entry(3)], next_before_version: null };
  expect(appendEditVersionPage(current, page, 3)).toBeNull();
  for (const changed of [
    { order_id: "foreign" },
    { version_id: "foreign" },
    { current_version_id: "version-6" },
    { revision: 10 },
    { history: [entry(4)] },
    { next_before_version: 4 },
  ])
    expect(
      appendEditVersionPage(current, { ...page, ...changed }, 4),
    ).toBeNull();
});
