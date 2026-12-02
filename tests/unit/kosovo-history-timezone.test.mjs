import { expect, test } from "vitest";
import { KOSOVO_INTL_TIME_ZONE } from "../../apps/web/src/shared/kosovo-time-zone.ts";

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: KOSOVO_INTL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

test("administration histories use Kosovo civil time across the spring and autumn changes", () => {
  for (const [instant, expected] of [
    ["2026-03-28T23:30:00Z", "29/03/2026, 00:30"],
    ["2026-03-29T01:30:00Z", "29/03/2026, 03:30"],
    ["2026-10-25T00:30:00Z", "25/10/2026, 02:30"],
    ["2026-10-25T01:30:00Z", "25/10/2026, 02:30"],
  ]) {
    expect(formatter.format(new Date(instant))).toBe(expected);
  }
});
