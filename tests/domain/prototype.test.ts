import { describe, expect, test } from "vitest";
import {
  parsePrototypeFilePath,
  parsePrototypeId,
  parsePrototypeLabel,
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
  test("trims and accepts up to 100 characters", () => {
    expect(parsePrototypeLabel(` ${"a".repeat(100)} `)).toEqual({
      ok: true,
      value: "a".repeat(100),
    });
  });

  test.each([
    ["a whitespace-only label", "   "],
    ["more than 100 characters", "a".repeat(101)],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeLabel(input)).toEqual({
      ok: false,
      error: "invalid-prototype-label",
    });
  });
});

describe("parsePrototypeFilePath", () => {
  test("accepts a relative path", () => {
    expect(parsePrototypeFilePath("assets/css/site.css")).toEqual({
      ok: true,
      value: "assets/css/site.css",
    });
  });

  test.each([
    ["an absolute path", "/index.html"],
    ["a current-directory segment", "./index.html"],
    ["a parent-directory segment", "../index.html"],
    ["a backslash", "assets\\site.css"],
  ])("rejects %s", (_, input) => {
    expect(parsePrototypeFilePath(input)).toEqual({
      ok: false,
      error: "invalid-prototype-file-path",
    });
  });
});
