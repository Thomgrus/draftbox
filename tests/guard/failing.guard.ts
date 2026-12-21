import { expect, test } from "vitest";

test("fails, so that check.ts can see the failure reach the exit code", () => {
  expect(true).toBe(false);
});
