import { cruise } from "dependency-cruiser";
import extractDepcruiseOptions from "dependency-cruiser/config-utl/extract-depcruise-options";
import { expect, test } from "vitest";

const options = await extractDepcruiseOptions("./.dependency-cruiser.mjs");
const FIXTURES = "tests/fixtures/architecture";

async function cruiseSrc(baseDir: string) {
  const { output } = await cruise(["src"], { ...options, baseDir });
  if (typeof output === "string") throw new Error("expected a cruise result");
  return output;
}

test.each(["domain", "application"])(
  "src/%s has modules to check",
  async (layer) => {
    const { modules } = await cruiseSrc(".");
    expect(modules.map((module) => module.source)).toContainEqual(
      expect.stringMatching(new RegExp(`^src/${layer}/`)),
    );
  },
);

test("the clean fixture passes", async () => {
  const { summary } = await cruiseSrc(`${FIXTURES}/clean`);
  expect(summary.violations).toEqual([]);
});

test.each<[string, string[]]>([
  [
    "domain-imports-application",
    ["domain-imports-only-domain: src/domain/space.ts"],
  ],
  [
    "domain-imports-node-builtin",
    ["domain-imports-only-domain: src/domain/space-slug.ts"],
  ],
  [
    "domain-dynamic-import",
    ["domain-imports-only-domain: src/domain/space.ts"],
  ],
  [
    "application-imports-npm-package",
    [
      "application-imports-only-domain-and-application: src/application/fake-clock.ts",
    ],
  ],
  [
    "application-imports-adapter",
    [
      "application-imports-only-domain-and-application: src/application/create-space.ts",
      "only-composition-imports-adapters: src/application/create-space.ts",
    ],
  ],
  [
    "application-reexports-adapter",
    [
      "application-imports-only-domain-and-application: src/application/space-repository.ts",
      "only-composition-imports-adapters: src/application/space-repository.ts",
    ],
  ],
  ["cycle", ["no-import-cycles: src/domain/draft.ts"]],
])("the %s fixture is rejected", async (fixture, expected) => {
  const { summary } = await cruiseSrc(`${FIXTURES}/${fixture}`);
  const found = summary.violations.map(
    (violation) => `${violation.rule.name}: ${violation.from}`,
  );
  expect(found.sort()).toEqual(expected);
});
