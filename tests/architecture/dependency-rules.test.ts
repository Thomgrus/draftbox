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

test("the clean fixture passes", async () => {
  const { summary } = await cruiseSrc(`${FIXTURES}/clean`);
  expect(summary.violations).toEqual([]);
});

test.each([
  ["domain-imports-only-domain", "domain-imports-application"],
  [
    "application-imports-only-domain-and-application",
    "application-imports-npm-package",
  ],
  ["only-composition-imports-adapters", "application-imports-adapter"],
  ["no-import-cycles", "cycle"],
])("%s fires on the %s fixture", async (rule, fixture) => {
  const { summary } = await cruiseSrc(`${FIXTURES}/${fixture}`);
  expect(summary.violations.map((violation) => violation.rule.name)).toContain(
    rule,
  );
});
