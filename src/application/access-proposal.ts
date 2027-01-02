import {
  canViewPrototype,
  isFirstAtItsDomain,
  roleOf,
  type SpaceAccess,
} from "../domain/access.ts";
import type { Email } from "../domain/email.ts";
import { LIMITS } from "../domain/limits.ts";
import type { PrototypeId } from "../domain/prototype.ts";
import { managedSpace } from "./managed-space.ts";
import { type OwningDeps, ownedPrototype } from "./owned-prototype.ts";
import type {
  AccessProposalRepository,
  ProposalNumbers,
  PrototypeRepository,
} from "./ports/driven.ts";
import type {
  ConfirmProposal,
  GrantAccess,
  ProposalView,
  ProposeAccess,
  RefuseProposal,
  ViewProposal,
} from "./ports/driving.ts";

const OVER = { ok: false, error: "proposal-over" } as const;

export function proposeAccess(
  deps: OwningDeps & {
    readonly accessProposals: Pick<AccessProposalRepository, "insert">;
    readonly proposalNumbers: ProposalNumbers;
  },
): ProposeAccess {
  return {
    async execute({ actor, prototypeId, email }) {
      const prototype = await ownedPrototype(deps, actor.person, prototypeId);
      if (prototype === undefined) {
        return { ok: false, error: "prototype-not-found" };
      }
      const number = deps.proposalNumbers.draw();
      // Who has access already is not looked at: what came of that would
      // tell the agent.
      const ends = await deps.accessProposals.insert(
        deps.proposalNumbers.idOf(number),
        { grant: actor.grant, prototypeId, email },
        LIMITS.accessProposalTime,
        LIMITS.accessProposalsPerGrant,
      );
      if (!ends.ok) return ends;
      deps.journal.record({
        kind: "access-proposed",
        client: actor.client,
        space: prototype.spaceId,
        prototypeId,
      });
      return { ok: true, value: { number, endsAt: ends.value } };
    },
  };
}

function askedOf(
  access: SpaceAccess,
  prototypeId: PrototypeId,
  email: Email,
): ProposalView["asked"] {
  if (roleOf(access, email) === "owner") return { kind: "own-address" };
  return canViewPrototype(access, prototypeId, email)
    ? { kind: "has-access" }
    : { kind: "to-answer", firstAtDomain: isFirstAtItsDomain(access, email) };
}

export function viewProposal(
  deps: OwningDeps & {
    readonly accessProposals: Pick<AccessProposalRepository, "find">;
    readonly proposalNumbers: Pick<ProposalNumbers, "idOf">;
  },
): ViewProposal {
  return {
    async execute({ actor, number }) {
      const found = await deps.accessProposals.find(
        deps.proposalNumbers.idOf(number),
        actor,
      );
      if (found === undefined) return OVER;
      const { prototypeId, ...proposed } = found;
      const prototype = await deps.prototypes.findById(prototypeId);
      if (prototype === undefined) return OVER;
      const target = { scope: "prototype", prototypeId } as const;
      const access = await managedSpace(deps, actor, prototype.spaceId, target);
      if (access === undefined) return OVER;
      const asked = askedOf(access, prototypeId, proposed.email);
      return { ok: true, value: { ...proposed, prototype, asked } };
    },
  };
}

type AnsweringDeps = {
  readonly accessProposals: Pick<AccessProposalRepository, "take">;
  readonly proposalNumbers: Pick<ProposalNumbers, "idOf">;
  readonly prototypes: Pick<PrototypeRepository, "findById">;
};

// Takes the proposal for the one answer it gets, whatever that is.
async function taken(
  deps: AnsweringDeps,
  { actor, number }: Parameters<RefuseProposal["execute"]>[0],
) {
  const proposal = await deps.accessProposals.take(
    deps.proposalNumbers.idOf(number),
    actor,
  );
  if (proposal === undefined) return undefined;
  const prototype = await deps.prototypes.findById(proposal.prototypeId);
  return prototype && { ...proposal, space: prototype.spaceId };
}

export function confirmProposal(
  deps: AnsweringDeps & { readonly grantAccess: GrantAccess },
): ConfirmProposal {
  return {
    async execute(command) {
      const proposal = await taken(deps, command);
      if (proposal === undefined) return OVER;
      const { space, prototypeId, email } = proposal;
      const granted = await deps.grantAccess.execute({
        actor: command.actor,
        space,
        email,
        target: { scope: "prototype", prototypeId },
      });
      if (!granted.ok && granted.error === "space-not-found") return OVER;
      return { ok: true, value: { ...proposal, given: granted.ok } };
    },
  };
}

export function refuseProposal(deps: AnsweringDeps): RefuseProposal {
  return {
    async execute(command) {
      const proposal = await taken(deps, command);
      if (proposal === undefined) return OVER;
      const { space, prototypeId } = proposal;
      return { ok: true, value: { space, prototypeId } };
    },
  };
}
