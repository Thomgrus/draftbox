import { describe, expect, test } from "vitest";
import { parseSignInTransaction } from "../../src/application/ports/sign-in.ts";

describe("a sign-in transaction", () => {
  test.each([
    ["letters, digits, dots, dashes and underscores", "aZ09._-"],
    ["one character", "a"],
    ["512 characters", "a".repeat(512)],
  ])("is made of %s", (_, input) => {
    expect(parseSignInTransaction(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    ["nothing", ""],
    ["513 characters", "a".repeat(513)],
    ["a space", "a b"],
    ["what ends a cookie", "a;b"],
    ["a line after", "a\nb"],
    ["something else first", "=a"],
    ["something else last", "a="],
  ])("is not made of %s", (_, input) => {
    expect(parseSignInTransaction(input)).toEqual({
      ok: false,
      error: "invalid-sign-in-transaction",
    });
  });
});
