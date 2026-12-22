import { defineConfig } from "vitest/config";

// Only tests/: an interrupted or crashed Stryker run leaves its sandbox, with
// copies of the tests, in .stryker-tmp/.
const DATABASE_TESTS = "tests/**/*.database.test.ts";
const STORAGE_TESTS = "tests/**/*.storage.test.ts";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "memory",
          include: ["tests/**/*.test.ts"],
          exclude: [DATABASE_TESTS, STORAGE_TESTS],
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
          // Tests that need the file storage started by globalSetup.
          name: "storage",
          include: [STORAGE_TESTS],
          globalSetup: ["tests/adapters/s3/storage.ts"],
        },
      },
    ],
  },
});
