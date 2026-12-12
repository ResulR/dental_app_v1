import { expect, test } from "vitest";
import { uniqueDraftTeeth } from "../../apps/web/src/features/orders/unique-draft-teeth.ts";

test("draft teeth must not conceal duplicate FDI selections", () => {
  expect(uniqueDraftTeeth([])).toBe(true);
  expect(uniqueDraftTeeth([{ fdi: 11 }, { fdi: 21 }])).toBe(true);
  expect(uniqueDraftTeeth([{ fdi: 11 }, { fdi: 11 }])).toBe(false);
});
