import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import { DIGEST_FORMAT, SECRET_FORMAT } from "./secret.ts";

// What names, in the address of its page, an access that an agent proposes
// to give. Nobody guesses it, and it opens nothing by itself: the page
// answers the person the agent acts for, in a session of theirs.
export type ProposalNumber = Brand<string, "ProposalNumber">;

function isProposalNumber(input: string): input is ProposalNumber {
  return SECRET_FORMAT.test(input);
}

export function parseProposalNumber(
  input: string,
): Result<ProposalNumber, "invalid-proposal-number"> {
  return isProposalNumber(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-proposal-number" };
}

// What the storage knows a proposal by.
export type ProposalId = Brand<string, "ProposalId">;

function isProposalId(input: string): input is ProposalId {
  return DIGEST_FORMAT.test(input);
}

export function parseProposalId(
  input: string,
): Result<ProposalId, "invalid-proposal-id"> {
  return isProposalId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-proposal-id" };
}
