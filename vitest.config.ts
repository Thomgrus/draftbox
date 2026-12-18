import { defineConfig } from "vitest/config";

export default defineConfig({
  // Only tests/: an interrupted or crashed Stryker run leaves its sandbox,
  // with copies of the tests, in .stryker-tmp/.
  test: { include: ["tests/**/*.test.ts"] },
});
