export default {
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  // The tables are left out. What the tests run is the migrations, so no test
  // sees a change to a constraint; the lint task does, as it fails when the
  // tables ask for a migration that is not written.
  // So are the two entry points, the application and the sweep: their tests
  // run them as processes of their own, where no mutant is switched on.
  mutate: [
    "src/**/*.ts",
    "src/**/*.tsx",
    "!src/adapters/postgres/schema.ts",
    "!src/composition/main.ts",
    "!src/composition/sweep.ts",
  ],
  // Not copied to where the mutants run: a link to a folder, which Stryker
  // cannot copy, and which no test reads.
  ignorePatterns: [".claude/skills"],
  thresholds: { break: 100 },
};
