import { describe, expect, test } from "vitest";
import { randomSessionTokens } from "../../../src/adapters/system/session-tokens.ts";
import { parseSessionToken } from "../../../src/domain/session.ts";
import { unwrap } from "../../unwrap.ts";

describe("random session tokens", () => {
  test("draws tokens that are all different", () => {
    const tokens = Array.from({ length: 1000 }, randomSessionTokens.draw);

    expect(new Set(tokens).size).toBe(1000);
  });

  test("draws 32 bytes", () => {
    const token = randomSessionTokens.draw();

    expect(Buffer.from(token, "base64url")).toHaveLength(32);
  });

  test("knows a session by the SHA-256 of its token", () => {
    const token = unwrap(parseSessionToken("a".repeat(43)));

    expect(randomSessionTokens.idOf(token)).toBe(
      "66d34fba71f8f450f7e45598853e53bfc23bbd129027cbb131a2f4ffd7878cd0",
    );
  });
});
