import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import { DIGEST_FORMAT, SECRET_FORMAT } from "./secret.ts";

// What a program shows to publish versions of one prototype for an agent,
// and nothing else: a secret that the agent is given for it, instead of the
// token that opens all the agent may do.
export type PublishingTicket = Brand<string, "PublishingTicket">;

function isPublishingTicket(input: string): input is PublishingTicket {
  return SECRET_FORMAT.test(input);
}

export function parsePublishingTicket(
  input: string,
): Result<PublishingTicket, "invalid-publishing-ticket"> {
  return isPublishingTicket(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-publishing-ticket" };
}

// What the storage knows a ticket by.
export type PublishingTicketId = Brand<string, "PublishingTicketId">;

function isPublishingTicketId(input: string): input is PublishingTicketId {
  return DIGEST_FORMAT.test(input);
}

export function parsePublishingTicketId(
  input: string,
): Result<PublishingTicketId, "invalid-publishing-ticket-id"> {
  return isPublishingTicketId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-publishing-ticket-id" };
}
