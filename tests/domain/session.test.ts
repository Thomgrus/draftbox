import { describe, expect, test } from "vitest";
import {
  parsePrototypeSessionId,
  parsePrototypeSessionToken,
  parseSessionId,
  parseSessionToken,
} from "../../src/domain/session.ts";

describe.each([
  ["parseSessionToken", parseSessionToken, "invalid-session-token"],
  [
    "parsePrototypeSessionToken",
    parsePrototypeSessionToken,
    "invalid-prototype-session-token",
  ],
])("%s", (_, parse, error) => {
  test("takes 43 characters of base64url", () => {
    const token = `${"aZ09_-".repeat(7)}x`;

    expect(parse(token)).toEqual({ ok: true, value: token });
  });

  test.each([
    ["one character short", "a".repeat(42)],
    ["one character long", "a".repeat(44)],
    ["a character of plain base64", `${"a".repeat(42)}+`],
    ["a line after the token", `${"a".repeat(43)}\n`],
  ])("refuses %s", (_, input) => {
    expect(parse(input)).toEqual({ ok: false, error });
  });
});

describe.each([
  ["parseSessionId", parseSessionId, "invalid-session-id"],
  [
    "parsePrototypeSessionId",
    parsePrototypeSessionId,
    "invalid-prototype-session-id",
  ],
])("%s", (_, parse, error) => {
  test("takes 64 characters of lowercase hexadecimal", () => {
    const id = "0123456789abcdef".repeat(4);

    expect(parse(id)).toEqual({ ok: true, value: id });
  });

  test.each([
    ["one character short", "a".repeat(63)],
    ["one character long", "a".repeat(65)],
    ["a capital", `${"a".repeat(63)}A`],
    ["a letter past f", `${"a".repeat(63)}g`],
  ])("refuses %s", (_, input) => {
    expect(parse(input)).toEqual({ ok: false, error });
  });
});
