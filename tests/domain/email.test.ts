import { describe, expect, test } from "vitest";
import { parseEmail } from "../../src/domain/email.ts";

describe("parseEmail", () => {
  test.each([
    ["a control character", "a\u0000b@example.com"],
    ["ill-formed Unicode", "a\uD800b@example.com"],
  ])("rejects %s", (_, input) => {
    expect(parseEmail(input)).toEqual({ ok: false, error: "invalid-email" });
  });

  test("accepts 254 characters and rejects 255", () => {
    const longest = `${"a".repeat(242)}@example.com`;

    expect(parseEmail(longest)).toEqual({ ok: true, value: longest });
    expect(parseEmail(` ${longest} `)).toEqual({ ok: true, value: longest });
    expect(parseEmail(`a${longest}`)).toEqual({
      ok: false,
      error: "invalid-email",
    });
  });

  test("normalizes to trimmed lowercase", () => {
    expect(parseEmail("  Alice@Example.COM ")).toEqual({
      ok: true,
      value: "alice@example.com",
    });
  });

  test.each([
    ["an input without an @", "alice"],
    ["inner whitespace", "alice smith@example.com"],
    ["a domain without a dot", "alice@example"],
    ["a second @", "alice@example.com@example.org"],
  ])("rejects %s", (_, input) => {
    expect(parseEmail(input)).toEqual({ ok: false, error: "invalid-email" });
  });
});
