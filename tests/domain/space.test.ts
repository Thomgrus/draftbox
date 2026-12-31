import { describe, expect, test } from "vitest";
import {
  parseSpaceName,
  parseSpaceSlug,
  parseStoredSpaceName,
} from "../../src/domain/space.ts";

describe("parseSpaceSlug", () => {
  test("accepts twelve lowercase letters or digits", () => {
    expect(parseSpaceSlug("k3x9q2m7a1b4")).toEqual({
      ok: true,
      value: "k3x9q2m7a1b4",
    });
  });

  test.each([
    ["fewer than twelve characters", "k3x9q2m7a1b"],
    ["more than twelve characters", "k3x9q2m7a1b4c"],
    ["uppercase letters", "K3X9Q2M7A1B4"],
  ])("rejects %s", (_, input) => {
    expect(parseSpaceSlug(input)).toEqual({
      ok: false,
      error: "invalid-space-slug",
    });
  });
});

describe("parseSpaceName", () => {
  test.each([
    ["a control character", "Landing\u0000pages"],
    ["ill-formed Unicode", "Landing\uD800pages"],
  ])("rejects %s", (_, input) => {
    expect(parseSpaceName(input)).toEqual({
      ok: false,
      error: "invalid-space-name",
    });
  });

  test("trims and accepts up to 100 characters", () => {
    expect(parseSpaceName(` ${"a".repeat(100)} `)).toEqual({
      ok: true,
      value: "a".repeat(100),
    });
  });

  test.each([
    ["a whitespace-only name", "   "],
    ["a name that shows nothing", "\u3164"],
    ["more than 100 characters", "a".repeat(101)],
  ])("rejects %s", (_, input) => {
    expect(parseSpaceName(input)).toEqual({
      ok: false,
      error: "invalid-space-name",
    });
  });
});

describe("parseStoredSpaceName", () => {
  test.each([
    ["shows nothing", "\u3164"],
    ["has 100 characters", "a".repeat(100)],
  ])("accepts a name that %s", (_, input) => {
    expect(parseStoredSpaceName(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    ["no name", ""],
    ["more than 100 characters", "a".repeat(101)],
    ["a control character", "Landing\u0000pages"],
  ])("rejects %s", (_, input) => {
    expect(parseStoredSpaceName(input)).toEqual({
      ok: false,
      error: "invalid-space-name",
    });
  });
});
