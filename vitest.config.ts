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
    // Each names its place in the order, the slowest last. Stryker runs the
    // files one by one until a test fails, and left to itself vitest then
    // goes by the names of the projects: every mutant would go through the
    // installation before the tests in memory that kill it.
    projects: [
      {
        test: {
          name: "memory",
          sequence: { groupOrder: 1 },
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
          sequence: { groupOrder: 2 },
          include: [DATABASE_TESTS],
          globalSetup: ["tests/adapters/postgres/database.ts"],
          setupFiles: ["tests/adapters/postgres/emptied.ts"],
          fileParallelism: false,
          // More than a migration is given to connect on a busy machine.
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: "storage",
          sequence: { groupOrder: 1 },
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
          sequence: { groupOrder: 3 },
          testTimeout: 30_000,
          include: [INSTALLATION_TESTS],
          globalSetup: [
            "tests/adapters/postgres/database.ts",
            "tests/adapters/s3/storage.ts",
          ],
          setupFiles: ["tests/adapters/postgres/emptied.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
