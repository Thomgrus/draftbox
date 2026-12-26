import { setTimeout as later } from "node:timers/promises";
import { expect, test } from "vitest";
import { systemStopwatch } from "../../../src/adapters/system/stopwatch.ts";

test("the system stopwatch counts the milliseconds that go by", async () => {
  const before = systemStopwatch.elapsed();
  await later(20);
  const gone = systemStopwatch.elapsed() - before;

  // A timer may fire a millisecond early.
  expect(gone).toBeGreaterThanOrEqual(19);
  expect(gone).toBeLessThan(5000);
});
