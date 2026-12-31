import { describe, expect, test } from "vitest";
import {
  parsePrototypeFilePath,
  parsePrototypeId,
  parsePrototypeLabel,
  parseStoredPrototypeLabel,
} from "../../src/domain/prototype.ts";

describe("parsePrototypeId", () => {
  test("accepts twelve lowercase letters or digits", () => {
    expect(parsePrototypeId("k3x9q2m7a1b4")).toEqual({
      ok: true,
      value: "k3x9q2m7a1b4",
    });
  });

  test.each([
    ["fewer than twelve characters", "k3x9q2m7a1b"],
    ["more than twelve characters", "k3x9q2m7a1b4c"],
    ["uppercase letters", "K3X9Q2M7A1B4"],
    ["a character DNS labels do not allow", "k3x9q2m7a1b_"],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeId(input)).toEqual({
      ok: false,
      error: "invalid-prototype-id",
    });
  });
});

describe("parsePrototypeLabel", () => {
  test.each([
    ["a control character", "Hero\u0000v2"],
    ["ill-formed Unicode", "Hero\uD800v2"],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeLabel(input)).toEqual({
      ok: false,
      error: "invalid-prototype-label",
    });
  });

  test("trims and accepts up to 100 characters", () => {
    expect(parsePrototypeLabel(` ${"a".repeat(100)} `)).toEqual({
      ok: true,
      value: "a".repeat(100),
    });
  });

  test.each([
    ["a whitespace-only label", "   "],
    ["a label that shows nothing", "\u3164"],
    ["more than 100 characters", "a".repeat(101)],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeLabel(input)).toEqual({
      ok: false,
      error: "invalid-prototype-label",
    });
  });
});

describe("parseStoredPrototypeLabel", () => {
  test.each([
    ["shows nothing", "\u3164"],
    ["has 100 characters", "a".repeat(100)],
  ])("accepts a label that %s", (_, input) => {
    expect(parseStoredPrototypeLabel(input)).toEqual({
      ok: true,
      value: input,
    });
  });

  test.each([
    ["no label", ""],
    ["more than 100 characters", "a".repeat(101)],
    ["a control character", "Hero\u0000v2"],
  ])("rejects %s", (_, input) => {
    expect(parseStoredPrototypeLabel(input)).toEqual({
      ok: false,
      error: "invalid-prototype-label",
    });
  });
});

describe("parsePrototypeFilePath", () => {
  test.each([
    ["a relative path", "assets/css/site.css"],
    ["accented letters in composed form", "pages/pr\u00e9sentation.html"],
    ["spaces and brackets", "blog/[slug] (draft).html"],
    ["512 characters", `${"a".repeat(507)}.html`],
    ["the reserved folder's name further down", "pages/.draftbox/a.html"],
    ["a name that starts like the reserved folder's", ".draftbox.html"],
  ])("accepts %s", (_, input) => {
    expect(parsePrototypeFilePath(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    ["an absolute path", "/index.html"],
    ["a current-directory segment", "./index.html"],
    ["a file in the reserved folder", ".draftbox/pass"],
    ["the reserved folder's name alone", ".draftbox"],
    ["a parent-directory segment", "../index.html"],
    ["a backslash", "assets\\site.css"],
    ["more than 512 characters", `${"a".repeat(508)}.html`],
    ["a question mark", "search?q.html"],
    ["a hash sign", "page#top.html"],
    ["a percent sign", "100%.png"],
    ["a line break", "a\nb.html"],
    ["a null character", "a\u0000b.html"],
    ["accented letters in decomposed form", "pages/pre\u0301sentation.html"],
    ["half of a surrogate pair", "a\ud800b.html"],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeFilePath(input)).toEqual({
      ok: false,
      error: "invalid-prototype-file-path",
    });
  });
});
