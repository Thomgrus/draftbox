import { describe, expect, test } from "vitest";
import {
  expiredSince,
  isFresh,
  parsePassChallenge,
  parsePassId,
  parsePassTicket,
  parsePassVerifier,
} from "../../src/domain/pass.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSessionId } from "../../src/domain/session.ts";
import { unwrap } from "../unwrap.ts";

describe.each([
  ["parsePassVerifier", parsePassVerifier, "invalid-pass-verifier"],
  ["parsePassTicket", parsePassTicket, "invalid-pass-ticket"],
])("%s", (_, parse, error) => {
  test("takes 43 characters of base64url", () => {
    const secret = `${"aZ09_-".repeat(7)}x`;

    expect(parse(secret)).toEqual({ ok: true, value: secret });
  });

  test.each([
    ["one character short", "a".repeat(42)],
    ["one character long", "a".repeat(44)],
    ["a character of plain base64", `${"a".repeat(42)}+`],
    ["a line after it", `${"a".repeat(43)}\n`],
  ])("refuses %s", (_, input) => {
    expect(parse(input)).toEqual({ ok: false, error });
  });
});

describe.each([
  ["parsePassChallenge", parsePassChallenge, "invalid-pass-challenge"],
  ["parsePassId", parsePassId, "invalid-pass-id"],
])("%s", (_, parse, error) => {
  test("takes 64 characters of lowercase hexadecimal", () => {
    const digest = "0123456789abcdef".repeat(4);

    expect(parse(digest)).toEqual({ ok: true, value: digest });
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

describe("a pass", () => {
  const issuedAt = new Date("2026-03-01T09:00:00Z");
  const pass = {
    sessionId: unwrap(parseSessionId("a".repeat(64))),
    prototypeId: unwrap(parsePrototypeId("p1aaaaaaaaaa")),
    challenge: unwrap(parsePassChallenge("c".repeat(64))),
    issuedAt,
  };
  const after = (time: number) => new Date(issuedAt.getTime() + time);

  test("is of use for less than a minute", () => {
    expect(isFresh(pass, after(0))).toBe(true);
    expect(isFresh(pass, after(59_999))).toBe(true);
    expect(isFresh(pass, after(60_000))).toBe(false);
  });

  test("is of no use once issued a minute ago or more", () => {
    expect(expiredSince(after(60_000))).toEqual(issuedAt);
  });
});
