import { defineConfig } from "vitest/config";

// Only tests/: an interrupted or crashed Stryker run leaves its sandbox, with
// copies of the tests, in .stryker-tmp/.
const DATABASE_TESTS = "tests/**/*.database.test.ts";
const STORAGE_TESTS = "tests/**/*.storage.test.ts";
const INSTALLATION_TESTS = "tests/**/*.installation.test.ts";
// Run by mise run image:smoke alone, with vitest.image.config.ts.
const IMAGE_TESTS = "tests/**/*.image.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "memory",
          include: ["tests/**/*.test.ts"],
          exclude: [
            DATABASE_TESTS,
            STORAGE_TESTS,
            INSTALLATION_TESTS,
            IMAGE_TESTS,
          ],
        },
      },
      {
        test: {
          // Tests that need the Postgres started by globalSetup. They share
          // one database, so they run one file at a time.
          name: "postgres",
          include: [DATABASE_TESTS],
          globalSetup: ["tests/adapters/postgres/database.ts"],
          fileParallelism: false,
        },
      },
      {
        test: {
          name: "storage",
          include: [STORAGE_TESTS],
          globalSetup: ["tests/adapters/s3/storage.ts"],
        },
      },
      {
        test: {
          // Tests of the application on a database and a storage of its
          // own, as an installation runs it. Some start it as a process,
          // more than once, which takes seconds on a busy machine.
          name: "installation",
          testTimeout: 30_000,
          include: [INSTALLATION_TESTS],
          globalSetup: [
            "tests/adapters/postgres/database.ts",
            "tests/adapters/s3/storage.ts",
          ],
          fileParallelism: false,
        },
      },
    ],
  },
});
