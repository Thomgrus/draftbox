import type {
  AccessProposalRepository,
  AgentGrantRepository,
  PublishingTicketRepository,
} from "../../src/application/ports/driven.ts";
import type { ProposalId } from "../../src/domain/access-proposal.ts";
import { type GrantId, parseGrantId } from "../../src/domain/agent.ts";
import type { AgentGrant } from "../../src/domain/agent-grant.ts";
import type { Email } from "../../src/domain/email.ts";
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

type Proposal = Ticket & { readonly email: Email; readonly madeAt: Date };

const at = (from: Date, seconds: number) =>
  new Date(from.getTime() + seconds * 1000);

export function inMemoryAgentGrants(deps: {
  readonly now: () => Date;
  // Whether a prototype is stored.
  readonly holds: (prototypeId: PrototypeId) => boolean;
}): {
  readonly repository: AgentGrantRepository;
  readonly tickets: PublishingTicketRepository;
  readonly proposals: AccessProposalRepository;
  // Stands for the authorization server, once a person allowed a client.
  readonly allow: (allowed: Allowed) => Promise<GrantId>;
  // What storage does of a prototype that is deleted.
  readonly forget: (prototypeId: PrototypeId) => void;
} {
  const { now } = deps;
  let approvals = 0;
  const kept = new Map<GrantId, Kept>();
  const tickets = new Map<PublishingTicketId, Ticket>();
  const proposals = new Map<ProposalId, Proposal>();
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
  function drop(
    held: Map<unknown, Ticket>,
    over: (one: Ticket) => boolean,
  ): void {
    for (const [id, one] of held) if (over(one)) held.delete(id);
  }
  // What the grant and the prototype of a ticket or a proposal let it last.
  function lasting(grant: GrantId, prototypeId: PrototypeId, lasts: number) {
    const given = kept.get(grant);
    if (given === undefined) {
      return { ok: false, error: "grant-not-found" } as const;
    }
    if (!deps.holds(prototypeId)) {
      return { ok: false, error: "prototype-not-found" } as const;
    }
    const ends = [
      at(given.from, given.lasts).getTime(),
      now().getTime() + lasts,
    ];
    return { ok: true, value: new Date(Math.min(...ends)) } as const;
  }
  // The proposal that waits for an answer of person, and its grant.
  function waiting(id: ProposalId, person: Email) {
    const proposal = proposals.get(id);
    const given = proposal && kept.get(proposal.grant);
    return given?.person === person && proposal && proposal.endsAt > now()
      ? { proposal, given }
      : undefined;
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
          drop(tickets, ({ grant }) => grant === id);
          drop(proposals, ({ grant }) => grant === id);
        }
        return any;
      },
    },
    tickets: {
      async insert(id, { grant, prototypeId }, lasts) {
        const ends = lasting(grant, prototypeId, lasts);
        if (!ends.ok) return ends;
        if (tickets.has(id)) throw new Error("ticket id taken");
        tickets.set(id, { grant, prototypeId, endsAt: ends.value });
        return ends;
      },
      async find(id) {
        const ticket = tickets.get(id);
        const given = ticket && kept.get(ticket.grant);
        if (!given || ticket.endsAt <= now()) return undefined;
        const { person, client, scopes } = given;
        const { grant, prototypeId } = ticket;
        return { agent: { person, client, grant, scopes }, prototypeId };
      },
      deleteExpired: async () => drop(tickets, ({ endsAt }) => endsAt <= now()),
    },
    proposals: {
      async insert(id, { grant, prototypeId, email }, lasts, most) {
        const ends = lasting(grant, prototypeId, lasts);
        if (!ends.ok) return ends;
        const live = [...proposals.values()].filter(
          (one) => one.grant === grant && one.endsAt > now(),
        );
        if (live.length >= most) {
          return { ok: false, error: "too-many-proposals" };
        }
        if (proposals.has(id)) throw new Error("proposal id taken");
        proposals.set(id, {
          grant,
          prototypeId,
          email,
          madeAt: now(),
          endsAt: ends.value,
        });
        return ends;
      },
      async find(id, person) {
        const found = waiting(id, person);
        if (found === undefined) return undefined;
        const { prototypeId, email, madeAt, endsAt } = found.proposal;
        const { client, name } = found.given;
        return {
          prototypeId,
          email,
          client,
          name,
          ago: now().getTime() - madeAt.getTime(),
          left: endsAt.getTime() - now().getTime(),
        };
      },
      async take(id, person) {
        const found = waiting(id, person);
        if (found === undefined) return undefined;
        proposals.delete(id);
        const { prototypeId, email } = found.proposal;
        return { prototypeId, email };
      },
      deleteExpired: async () =>
        drop(proposals, ({ endsAt }) => endsAt <= now()),
    },
    async allow(allowed) {
      approvals += 1;
      const id = unwrap(parseGrantId(`approval-${approvals}`));
      kept.set(id, { ...allowed, from: now() });
      return id;
    },
    forget(prototypeId) {
      drop(tickets, (ticket) => ticket.prototypeId === prototypeId);
      drop(proposals, (proposal) => proposal.prototypeId === prototypeId);
    },
  };
}
