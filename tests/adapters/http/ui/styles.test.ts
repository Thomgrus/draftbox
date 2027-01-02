import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const read = (name: string) =>
  readFileSync(`src/adapters/http/ui/assets/${name}`, "utf8");

// The colours a sheet names, each in light and in dark.
const coloursOf = (sheet: string) =>
  new Map(
    [
      ...sheet.matchAll(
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

// What is set on what in each sheet, and how far they are to stand apart,
// then what only sets things apart or is drawn for the eye, and tells nothing
// that is not told otherwise. The brand marks what has the focus too, which
// asks less of it than being read.
const ON_SHEET = ["paper", "hover", "done"];
const SHEETS = [
  {
    sheet: "styles.css",
    pairs: [
      { on: ON_SHEET, of: ["ink", "soft", "brand", "alert"], least: TEXT },
      { on: ON_SHEET, of: ["edge"], least: CONTROL },
      {
        on: ["brand", "brand-hover", "alert", "alert-hover"],
        of: ["on-fill"],
        least: TEXT,
      },
    ],
    decoration: ["line"],
  },
  {
    // The button is of the colour that is read around it.
    sheet: "home.css",
    pairs: [
      { on: ["ground"], of: ["on-ground"], least: TEXT },
      { on: ["on-ground", "pressed"], of: ["on-pressed"], least: TEXT },
    ],
    decoration: [
      ...["sheet", "trace", "guide", "front", "side", "print", "cast"],
      ...["deep", "green", "fresh", "red", "pink", "yellow", "cream"],
      ...["sky", "glass", "text", "text-line"],
    ],
  },
].map(({ sheet, pairs, decoration }) => ({
  sheet,
  decoration,
  colours: coloursOf(read(sheet)),
  pairs: pairs.flatMap(({ on, of, least }) =>
    on.flatMap((ground) => of.map((shown) => ({ shown, ground, least }))),
  ),
}));

describe.each(SHEETS)("$sheet", ({ sheet, pairs, decoration, colours }) => {
  describe.each(["light", "dark"] as const)("in %s", (scheme) => {
    const hex = (name: string) => colours.get(name)?.[scheme] ?? "";

    test.each(pairs)("$shown stands out from $ground", (pair) => {
      expect(
        contrast(hex(pair.shown), hex(pair.ground)),
      ).toBeGreaterThanOrEqual(pair.least);
    });
  });

  test("names every colour, and holds every name to a contrast or says that it is decoration", () => {
    const written = read(sheet).match(
      /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/gi,
    );
    const held = pairs.flatMap(({ shown, ground }) => [shown, ground]);

    expect(written).toHaveLength(2 * colours.size);
    expect(new Set([...held, ...decoration])).toEqual(new Set(colours.keys()));
  });
});
