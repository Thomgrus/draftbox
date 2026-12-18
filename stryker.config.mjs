export default {
  plugins: ["@stryker-mutator/vitest-runner"],
  testRunner: "vitest",
  mutate: ["src/domain/**/*.ts", "src/application/**/*.ts"],
  // Stryker rewrites the sandbox tsconfig with the TypeScript 6 API, which TypeScript 7 no longer ships
  // (stryker-mutator/stryker-js#6111). This tsconfig needs no rewrite, so name no file.
  tsconfigFile: "",
  thresholds: { break: 100 },
};
