import { describe, expect, test } from "vitest";
import { parseEmail } from "../../src/domain/email.ts";

describe("parseEmail", () => {
  test("normalizes to trimmed lowercase", () => {
    expect(parseEmail("  Alice@Example.COM ")).toEqual({
      ok: true,
      value: "alice@example.com",
    });
  });

  test.each([
    "",
    "alice",
    "alice@",
    "@example.com",
    "alice@example",
    "alice smith@example.com",
    "alice@@example.com",
  ])("rejects %j", (input) => {
    expect(parseEmail(input)).toEqual({ ok: false, error: "invalid-email" });
  });
});
