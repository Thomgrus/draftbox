import { EmptyTestViolation } from "archunit";
import { describe, expect, test } from "vitest";
import { architectureRules, type RuleName } from "./rules.ts";

const FIXTURES = "tests/fixtures/architecture";
const RULES = Object.keys(architectureRules("src")) as RuleName[];

function violations(root: string, rule: RuleName) {
  return architectureRules(root)[rule]();
}

test.each(RULES)("src: %s", async (rule) => {
  expect(await violations("src", rule)).toEqual([]);
});

describe("fixtures", () => {
  test.each(RULES)("clean passes: %s", async (rule) => {
    expect(await violations(`${FIXTURES}/clean/src`, rule)).toEqual([]);
  });

  test.each<[RuleName, string, string]>([
    [
      "domain imports only domain",
      "domain-imports-application",
      "domain/space.ts",
    ],
    [
      "domain imports only domain",
      "domain-imports-package",
      "domain/space-slug.ts",
    ],
    [
      "application imports only domain and application",
      "application-imports-adapter",
      "application/create-space.ts",
    ],
    [
      "application imports only domain and application",
      "application-imports-package",
      "application/draft-id.ts",
    ],
    [
      "only the composition root imports adapters",
      "application-imports-adapter",
      "application/create-space.ts",
    ],
    ["no import cycles", "cycle", "domain/space.ts"],
  ])("%s: %s is reported", async (rule, fixture, offender) => {
    const found = await violations(`${FIXTURES}/${fixture}/src`, rule);
    expect(JSON.stringify(found)).toContain(
      `"${FIXTURES}/${fixture}/src/${offender}"`,
    );
  });

  test.each<RuleName>([
    "domain imports only domain",
    "application imports only domain and application",
  ])("%s: a layer without source files is reported", async (rule) => {
    const found = await violations(`${FIXTURES}/missing-layers/src`, rule);
    expect(found).toContainEqual(expect.any(EmptyTestViolation));
  });
});
