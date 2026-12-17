import { defineConfig } from "vitest/config";

export default defineConfig({
  // Only tests/: a leftover Stryker sandbox in .stryker-tmp/ holds copies of the tests.
  test: { include: ["tests/**/*.test.ts"] },
});
