import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const SHEET = readFileSync("src/adapters/http/ui/assets/styles.css", "utf8");

// The colours the sheet names, each in light and in dark.
const COLOURS = new Map(
  [
    ...SHEET.matchAll(
      /--([\w-]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);/g,
    ),
  ].map(([, name = "", light = "", dark = ""]) => [name, { light, dark }]),
);

// How much of the light a colour gives back, as WCAG 2.2 defines it:
// https://www.w3.org/TR/WCAG22/#dfn-relative-luminance
function luminance(colour: string) {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => {
    const part = Number.parseInt(colour.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// How far two colours stand from one another, from 1 to 21:
// https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio
function contrast(one: string, other: string) {
  const [dark = 0, light = 0] = [luminance(one), luminance(other)].sort(
    (a, b) => a - b,
  );
  return (light + 0.05) / (dark + 0.05);
}

// What WCAG 2.2 asks at level AA of a text, and of what shows where a
// control is.
const TEXT = 4.5;
const CONTROL = 3;

// What is set on what, and how far they are to stand apart. The brand marks
// what has the focus too, which asks less of it than being read.
const ON_SHEET = ["paper", "hover", "done"];
const PAIRS = [
  { on: ON_SHEET, of: ["ink", "soft", "brand", "alert"], least: TEXT },
  { on: ON_SHEET, of: ["edge"], least: CONTROL },
  {
    on: ["brand", "brand-hover", "alert", "alert-hover"],
    of: ["on-fill"],
    least: TEXT,
  },
].flatMap(({ on, of, least }) =>
  on.flatMap((ground) => of.map((shown) => ({ shown, ground, least }))),
);

// What only sets things apart, and tells nothing that is not told
// otherwise.
const DECORATION = ["line"];

describe.each(["light", "dark"] as const)("in %s", (scheme) => {
  const hex = (name: string) => COLOURS.get(name)?.[scheme] ?? "";

  test.each(PAIRS)("$shown stands out from $ground", (pair) => {
    expect(contrast(hex(pair.shown), hex(pair.ground))).toBeGreaterThanOrEqual(
      pair.least,
    );
  });
});

test("every colour of the sheet has a name, and every name is held to a contrast or said to be decoration", () => {
  const written = SHEET.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/gi);
  const held = PAIRS.flatMap(({ shown, ground }) => [shown, ground]);

  expect(written).toHaveLength(2 * COLOURS.size);
  expect(new Set([...held, ...DECORATION])).toEqual(new Set(COLOURS.keys()));
});
