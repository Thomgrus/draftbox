import { describe, expect, test } from "vitest";
import {
  randomPassTickets,
  randomPassVerifiers,
  randomProposalNumbers,
  randomPrototypeSessionTokens,
  randomPublishingTickets,
  randomSessionTokens,
} from "../../../src/adapters/system/session-tokens.ts";
import { parseProposalNumber } from "../../../src/domain/access-proposal.ts";
import {
  parsePassTicket,
  parsePassVerifier,
} from "../../../src/domain/pass.ts";
import { parsePublishingTicket } from "../../../src/domain/publishing-ticket.ts";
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

// SHA-256 of 43 times the letter a.
const DIGEST =
  "66d34fba71f8f450f7e45598853e53bfc23bbd129027cbb131a2f4ffd7878cd0";

describe.each([
  ["prototype session tokens", randomPrototypeSessionTokens.draw],
  ["pass tickets", randomPassTickets.draw],
  ["pass verifiers", randomPassVerifiers.draw],
  ["publishing tickets", randomPublishingTickets.draw],
  ["proposal numbers", randomProposalNumbers.draw],
])("random %s", (_, draw) => {
  test("are all different, and 32 bytes each", () => {
    const drawn = Array.from({ length: 1000 }, () => draw());

    expect(new Set(drawn).size).toBe(1000);
    expect(Buffer.from(drawn[0] ?? "", "base64url")).toHaveLength(32);
  });
});

describe("random passes", () => {
  test("knows a pass by the SHA-256 of its ticket", () => {
    const ticket = unwrap(parsePassTicket("a".repeat(43)));

    expect(randomPassTickets.idOf(ticket)).toBe(DIGEST);
  });

  test("challenges with the SHA-256 of a verifier", () => {
    const verifier = unwrap(parsePassVerifier("a".repeat(43)));

    expect(randomPassVerifiers.challengeOf(verifier)).toBe(DIGEST);
  });
});

test("a publishing ticket is known by its SHA-256", () => {
  const ticket = unwrap(parsePublishingTicket("a".repeat(43)));

  expect(randomPublishingTickets.idOf(ticket)).toBe(DIGEST);
});

test("a proposal is known by the SHA-256 of its number", () => {
  const number = unwrap(parseProposalNumber("a".repeat(43)));

  expect(randomProposalNumbers.idOf(number)).toBe(DIGEST);
});
