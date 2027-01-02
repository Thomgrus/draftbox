import { describe, expect, test } from "vitest";
import {
  parseProposalId,
  parseProposalNumber,
} from "../../src/domain/access-proposal.ts";

describe("parseProposalNumber", () => {
  test("takes 43 characters of base64url", () => {
    const secret = `${"aZ09_-".repeat(7)}x`;

    expect(parseProposalNumber(secret)).toEqual({ ok: true, value: secret });
  });

  test("refuses anything else", () => {
    expect(parseProposalNumber("a".repeat(42))).toEqual({
      ok: false,
      error: "invalid-proposal-number",
    });
  });
});

describe("parseProposalId", () => {
  test("takes 64 characters of lowercase hexadecimal", () => {
    const digest = "0123456789abcdef".repeat(4);

    expect(parseProposalId(digest)).toEqual({ ok: true, value: digest });
  });

  test("refuses anything else", () => {
    expect(parseProposalId("a".repeat(63))).toEqual({
      ok: false,
      error: "invalid-proposal-id",
    });
  });
});
