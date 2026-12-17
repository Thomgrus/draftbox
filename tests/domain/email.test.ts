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
    ["an input without an @", "alice"],
    ["inner whitespace", "alice smith@example.com"],
    ["a domain without a dot", "alice@example"],
  ])("rejects %s", (_, input) => {
    expect(parseEmail(input)).toEqual({ ok: false, error: "invalid-email" });
  });
});
