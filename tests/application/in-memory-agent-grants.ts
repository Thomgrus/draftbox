import type {
  AgentGrantRepository,
  PublishingTicketRepository,
} from "../../src/application/ports/driven.ts";
import { type GrantId, parseGrantId } from "../../src/domain/agent.ts";
import type { AgentGrant } from "../../src/domain/agent-grant.ts";
import type { PrototypeId } from "../../src/domain/prototype.ts";
import type { PublishingTicketId } from "../../src/domain/publishing-ticket.ts";
import type { Allowed } from "../contracts/agent-grant-repository.ts";
import { unwrap } from "../unwrap.ts";

type Kept = Allowed & { readonly from: Date };
type Ticket = {
  readonly grant: GrantId;
  readonly prototypeId: PrototypeId;
  readonly endsAt: Date;
};

const at = (from: Date, seconds: number) =>
  new Date(from.getTime() + seconds * 1000);

export function inMemoryAgentGrants(deps: {
  readonly now: () => Date;
  // Whether a prototype is stored.
  readonly holds: (prototypeId: PrototypeId) => boolean;
}): {
  readonly repository: AgentGrantRepository;
  readonly tickets: PublishingTicketRepository;
  // Stands for the authorization server, once a person allowed a client.
  readonly allow: (allowed: Allowed) => Promise<GrantId>;
  // What storage does of a prototype that is deleted.
  readonly forget: (prototypeId: PrototypeId) => void;
} {
  const { now } = deps;
  let approvals = 0;
  const kept = new Map<GrantId, Kept>();
  const tickets = new Map<PublishingTicketId, Ticket>();
  function usable([id, allowed]: [GrantId, Kept]): AgentGrant[] {
    const { from, lasts, holds, person: _, ...grant } = allowed;
    const ends = [
      ...holds
        .filter((held) => !held.used && at(from, held.lasts) > now())
        .map((held) =>
          at(from, held.kind === "AccessToken" ? held.lasts : lasts),
        ),
      ...[...tickets.values()]
        .filter((ticket) => ticket.grant === id && ticket.endsAt > now())
        .map(({ endsAt }) => endsAt),
    ].sort((a, b) => a.getTime() - b.getTime());
    const endsAt = ends.at(-1);
    return endsAt === undefined || at(from, lasts) <= now()
      ? []
      : [{ ...grant, endsAt }];
  }
  function drop(over: (ticket: Ticket) => boolean) {
    for (const [id, ticket] of tickets) if (over(ticket)) tickets.delete(id);
  }
  return {
    repository: {
      usableOf: async (person) =>
        [...kept]
          .filter(([, allowed]) => allowed.person === person)
          .flatMap(usable),
      async revoke(person, client) {
        let any = false;
        for (const [id, allowed] of kept) {
          if (allowed.person !== person || allowed.client !== client) continue;
          any = true;
          kept.delete(id);
          drop(({ grant }) => grant === id);
        }
        return any;
      },
    },
    tickets: {
      async insert(id, { grant, prototypeId }, lasts) {
        const given = kept.get(grant);
        if (given === undefined) return { ok: false, error: "grant-not-found" };
        if (!deps.holds(prototypeId)) {
          return { ok: false, error: "prototype-not-found" };
        }
        if (tickets.has(id)) throw new Error("ticket id taken");
        const endsAt = new Date(
          Math.min(
            at(given.from, given.lasts).getTime(),
            now().getTime() + lasts,
          ),
        );
        tickets.set(id, { grant, prototypeId, endsAt });
        return { ok: true, value: endsAt };
      },
      async find(id) {
        const ticket = tickets.get(id);
        const given = ticket && kept.get(ticket.grant);
        if (!given || ticket.endsAt <= now()) return undefined;
        const { person, client, scopes } = given;
        const { grant, prototypeId } = ticket;
        return { agent: { person, client, grant, scopes }, prototypeId };
      },
      deleteExpired: async () => drop(({ endsAt }) => endsAt <= now()),
    },
    async allow(allowed) {
      approvals += 1;
      const id = unwrap(parseGrantId(`approval-${approvals}`));
      kept.set(id, { ...allowed, from: now() });
      return id;
    },
    forget: (prototypeId) =>
      drop((ticket) => ticket.prototypeId === prototypeId),
  };
}
