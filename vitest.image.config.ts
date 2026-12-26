import { defineConfig } from "vitest/config";

// The tests of the image that mise run image builds, which need Docker:
// mise run image:smoke runs them, on a Postgres and a storage started for
// the run, one file at a time. Starting a container takes seconds on a busy
// machine.
export default defineConfig({
  test: {
    name: "image",
    include: ["tests/**/*.image.test.ts"],
    globalSetup: [
      "tests/adapters/postgres/database.ts",
      "tests/adapters/s3/storage.ts",
    ],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
