import { expect, test } from "vitest";
import { systemClock } from "../../../src/adapters/system/clock.ts";

test("the system clock tells the present instant", () => {
  const before = Date.now();
  const now = systemClock.now().getTime();
  const after = Date.now();

  expect(now).toBeGreaterThanOrEqual(before);
  expect(now).toBeLessThanOrEqual(after);
});
