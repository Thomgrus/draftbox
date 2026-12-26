import { expect, test } from "vitest";
import { systemStopwatch } from "../../../src/adapters/system/stopwatch.ts";

test("the system stopwatch counts from an instant of its own, and never goes back", () => {
  const readings = Array.from({ length: 1000 }, () =>
    systemStopwatch.elapsed(),
  );

  expect(readings).toEqual(readings.toSorted((a, b) => a - b));
  // Not the milliseconds of a date, which a clock that is set moves: less
  // than a year of them.
  expect(readings.at(-1)).toBeLessThan(365 * 24 * 60 * 60 * 1000);
  expect(readings.at(0)).toBeGreaterThan(0);
});
