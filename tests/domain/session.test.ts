import { describe, expect, test } from "vitest";
import { parseSessionId, parseSessionToken } from "../../src/domain/session.ts";

describe("parseSessionToken", () => {
  test("takes 43 characters of base64url", () => {
    const token = `${"aZ09_-".repeat(7)}x`;

    expect(parseSessionToken(token)).toEqual({ ok: true, value: token });
  });

  test.each([
    ["one character short", "a".repeat(42)],
    ["one character long", "a".repeat(44)],
    ["a character of plain base64", `${"a".repeat(42)}+`],
    ["a line after the token", `${"a".repeat(43)}\n`],
  ])("refuses %s", (_, input) => {
    expect(parseSessionToken(input)).toEqual({
      ok: false,
      error: "invalid-session-token",
    });
  });
});

describe("parseSessionId", () => {
  test("takes 64 characters of lowercase hexadecimal", () => {
    const id = "0123456789abcdef".repeat(4);

    expect(parseSessionId(id)).toEqual({ ok: true, value: id });
  });

  test.each([
    ["one character short", "a".repeat(63)],
    ["one character long", "a".repeat(65)],
    ["a capital", `${"a".repeat(63)}A`],
    ["a letter past f", `${"a".repeat(63)}g`],
  ])("refuses %s", (_, input) => {
    expect(parseSessionId(input)).toEqual({
      ok: false,
      error: "invalid-session-id",
    });
  });
});
