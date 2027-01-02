import { describe, expect, test } from "vitest";
import { parseEmail, parseProposedEmail } from "../../src/domain/email.ts";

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

describe("parseProposedEmail", () => {
  test("takes an address of 64 characters, as parseEmail stores it, and refuses 65", () => {
    const longest = `${"a".repeat(52)}@example.com`;

    expect(parseProposedEmail(` ${longest.toUpperCase()} `)).toEqual({
      ok: true,
      value: longest,
    });
    expect(parseProposedEmail(`a${longest}`)).toEqual({
      ok: false,
      error: "invalid-proposed-email",
    });
  });

  test("takes every sign that plain ASCII shows", () => {
    expect(parseProposedEmail("!#$%&'*+/=?^_`{|}~-@example.com")).toMatchObject(
      { ok: true },
    );
  });

  test.each([
    ["a letter of another script that looks like one of ours", "lé\u0430"],
    ["a letter with an accent", "léa"],
    ["a character that shows nothing", "le\u200ba"],
  ])("refuses %s, in the name and in the domain", (_, input) => {
    const refused = { ok: false, error: "invalid-proposed-email" };

    expect(parseProposedEmail(`${input}@example.com`)).toEqual(refused);
    expect(parseProposedEmail(`lea@${input}.com`)).toEqual(refused);
  });

  test("refuses what is no address", () => {
    expect(parseProposedEmail("lea")).toEqual({
      ok: false,
      error: "invalid-proposed-email",
    });
  });
});
