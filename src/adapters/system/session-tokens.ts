import { createHash, randomBytes } from "node:crypto";
import type {
  PassTickets,
  PassVerifiers,
  ProposalNumbers,
  PrototypeSessionTokens,
  PublishingTicketSecrets,
  SessionTokens,
} from "../../application/ports/driven.ts";
import {
  parseProposalId,
  parseProposalNumber,
} from "../../domain/access-proposal.ts";
import {
  parsePassChallenge,
  parsePassId,
  parsePassTicket,
  parsePassVerifier,
} from "../../domain/pass.ts";
import {
  parsePublishingTicket,
  parsePublishingTicketId,
} from "../../domain/publishing-ticket.ts";
import type { Result } from "../../domain/result.ts";
import {
  parsePrototypeSessionId,
  parsePrototypeSessionToken,
  parseSessionId,
  parseSessionToken,
} from "../../domain/session.ts";
import { drawn } from "./drawn.ts";

const TOKEN_BYTES = 32;

function random<Token extends string, Id>(
  parseToken: (input: string) => Result<Token, string>,
  parseId: (input: string) => Result<Id, string>,
) {
  return {
    draw: () =>
      drawn(parseToken(randomBytes(TOKEN_BYTES).toString("base64url"))),
    idOf: (token: Token) =>
      drawn(parseId(createHash("sha256").update(token).digest("hex"))),
  };
}

export const randomSessionTokens: SessionTokens = random(
  parseSessionToken,
  parseSessionId,
);

export const randomPrototypeSessionTokens: PrototypeSessionTokens = random(
  parsePrototypeSessionToken,
  parsePrototypeSessionId,
);

export const randomPassTickets: PassTickets = random(
  parsePassTicket,
  parsePassId,
);

export const randomPublishingTickets: PublishingTicketSecrets = random(
  parsePublishingTicket,
  parsePublishingTicketId,
);

export const randomProposalNumbers: ProposalNumbers = random(
  parseProposalNumber,
  parseProposalId,
);

const verifiers = random(parsePassVerifier, parsePassChallenge);

export const randomPassVerifiers: PassVerifiers = {
  draw: verifiers.draw,
  challengeOf: verifiers.idOf,
};
