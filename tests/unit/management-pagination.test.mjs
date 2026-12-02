import { expect, test } from "vitest";
import {
  nextPageHistory,
  previousPage,
} from "../../apps/web/src/shared/page-cursor-history.ts";

test("clinic and catalog directories can navigate back through pages without retaining results", () => {
  const first = nextPageHistory([], undefined);
  const second = nextPageHistory(first, "cursor-page-2");
  expect(previousPage(second)).toEqual({
    after: "cursor-page-2",
    history: first,
  });
  expect(previousPage(first)).toEqual({ after: undefined, history: [] });
  expect(first).toEqual([""]);
  expect(second).toEqual(["", "cursor-page-2"]);
});
