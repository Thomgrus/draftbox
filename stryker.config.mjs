export default {
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  // The tables are left out. What the tests run is the migrations, so no test
  // sees a change to a constraint; the lint task does, as it fails when the
  // tables ask for a migration that is not written.
  mutate: ["src/**/*.ts", "!src/adapters/postgres/schema.ts"],
  // Stryker rewrites the sandbox tsconfig with the TypeScript 6 API, which TypeScript 7 no longer ships
  // (stryker-mutator/stryker-js#6111). This tsconfig needs no rewrite, so name no file.
  tsconfigFile: "",
  thresholds: { break: 100 },
};
