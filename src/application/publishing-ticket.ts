import { allowed } from "../domain/agent.ts";
import { LIMITS } from "../domain/limits.ts";
import { isPublic } from "../domain/prototype.ts";
import { type OwningDeps, ownedPrototype } from "./owned-prototype.ts";
import type {
  PublishingTicketRepository,
  PublishingTicketSecrets,
} from "./ports/driven.ts";
import type {
  IssuePublishingTicket,
  ResolvePublishingTicket,
} from "./ports/driving.ts";

export function issuePublishingTicket(
  deps: OwningDeps & {
    readonly publishingTickets: Pick<PublishingTicketRepository, "insert">;
    readonly ticketSecrets: PublishingTicketSecrets;
    readonly publicLinks: boolean;
  },
): IssuePublishingTicket {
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
        ? {
            ok: true,
            value: {
              ticket,
              prototypeId,
              endsAt: ends.value,
              public: isPublic(prototype, deps.publicLinks),
            },
          }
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
