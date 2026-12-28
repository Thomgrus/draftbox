import { allowed } from "../domain/agent.ts";
import { LIMITS } from "../domain/limits.ts";
import { ownedPrototype } from "./owned-prototype.ts";
import type {
  PrototypeRepository,
  PublishingTicketRepository,
  PublishingTicketSecrets,
  SpaceAccessRepository,
} from "./ports/driven.ts";
import type {
  IssuePublishingTicket,
  ResolvePublishingTicket,
} from "./ports/driving.ts";

export function issuePublishingTicket(deps: {
  readonly prototypes: Pick<PrototypeRepository, "findById">;
  readonly access: Pick<SpaceAccessRepository, "find">;
  readonly publishingTickets: Pick<PublishingTicketRepository, "insert">;
  readonly ticketSecrets: PublishingTicketSecrets;
}): IssuePublishingTicket {
  return {
    async execute({ actor, prototypeId }) {
      const prototype = await ownedPrototype(deps, actor.person, prototypeId);
      if (prototype === undefined) {
        return { ok: false, error: "prototype-not-found" };
      }
      const ticket = deps.ticketSecrets.draw();
      const ends = await deps.publishingTickets.insert(
        deps.ticketSecrets.idOf(ticket),
        { grant: actor.grant, prototypeId },
        LIMITS.publishingTicketAge,
      );
      return ends.ok
        ? { ok: true, value: { ticket, prototypeId, endsAt: ends.value } }
        : ends;
    },
  };
}

export function resolvePublishingTicket(deps: {
  readonly publishingTickets: Pick<PublishingTicketRepository, "find">;
  readonly ticketSecrets: Pick<PublishingTicketSecrets, "idOf">;
}): ResolvePublishingTicket {
  return {
    async execute({ ticket }) {
      const held = await deps.publishingTickets.find(
        deps.ticketSecrets.idOf(ticket),
      );
      if (held === undefined) return undefined;
      const actor = allowed(held.agent, "publish");
      return actor.ok
        ? { actor: actor.value, prototypeId: held.prototypeId }
        : undefined;
    },
  };
}
