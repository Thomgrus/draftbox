import { defineConfig } from "vitest/config";

// The run that check.ts expects to fail. It starts the same Postgres as the
// real tests, because that is what once turned a failure into a success.
export default defineConfig({
  test: {
    include: ["tests/guard/failing.guard.ts"],
    globalSetup: ["tests/adapters/postgres/database.ts"],
  },
});
