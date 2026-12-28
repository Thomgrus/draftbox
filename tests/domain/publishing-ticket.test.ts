import { describe, expect, test } from "vitest";
import {
  parsePublishingTicket,
  parsePublishingTicketId,
} from "../../src/domain/publishing-ticket.ts";

describe("parsePublishingTicket", () => {
  test("takes 43 characters of base64url", () => {
    const secret = `${"aZ09_-".repeat(7)}x`;

    expect(parsePublishingTicket(secret)).toEqual({ ok: true, value: secret });
  });

  test("refuses anything else", () => {
    expect(parsePublishingTicket("a".repeat(42))).toEqual({
      ok: false,
      error: "invalid-publishing-ticket",
    });
  });
});

describe("parsePublishingTicketId", () => {
  test("takes 64 characters of lowercase hexadecimal", () => {
    const digest = "0123456789abcdef".repeat(4);

    expect(parsePublishingTicketId(digest)).toEqual({
      ok: true,
      value: digest,
    });
  });

  test("refuses anything else", () => {
    expect(parsePublishingTicketId("a".repeat(63))).toEqual({
      ok: false,
      error: "invalid-publishing-ticket-id",
    });
  });
});
