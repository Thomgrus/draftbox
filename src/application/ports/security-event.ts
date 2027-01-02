import type { AccessTarget } from "../../domain/access.ts";
import type { AgentScope, ClientId } from "../../domain/agent.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { SpaceSlug } from "../../domain/space.ts";

// What part of the application was reached for.
type Reached = { readonly space: SpaceSlug; readonly target: AccessTarget };

// What whoever watches over an installation is told of who gets in and what
// they may do. It tells what happened and to what, never who it was: no
// event has a place for a person, their address or a secret of theirs.
export type SecurityEvent =
  | { readonly kind: "signed-in" }
  | { readonly kind: "sign-in-refused" }
  // Someone signed in may found no space here, and tried to, by themselves
  // or through the client of an agent.
  | {
      readonly kind: "founding-refused";
      readonly client: ClientId | undefined;
    }
  // Someone signed in, or an agent of theirs, reached for what is there and
  // not theirs to reach. They are told that it does not exist.
  | ({ readonly kind: "access-refused" } & Reached)
  | ({ readonly kind: "access-granted" } & Reached)
  | ({ readonly kind: "access-revoked" } & Reached)
  // The owner of a prototype opened it to anyone who has its address, or took
  // that back.
  | {
      readonly kind: "made-public" | "made-private";
      readonly space: SpaceSlug;
      readonly prototypeId: PrototypeId;
    }
  | {
      readonly kind: "agent-allowed";
      readonly client: ClientId;
      readonly scopes: readonly AgentScope[];
    }
  | { readonly kind: "agent-revoked"; readonly client: ClientId }
  // An agent founded a space, which the person it acts for owns.
  | {
      readonly kind: "agent-founded";
      readonly client: ClientId;
      readonly space: SpaceSlug;
    }
  // An agent asked the person it acts for to let someone open a prototype.
  // Nobody was let in for that.
  | {
      readonly kind: "access-proposed";
      readonly client: ClientId;
      readonly space: SpaceSlug;
      readonly prototypeId: PrototypeId;
    }
  // A code or a refresh token of the client came back once used: two hold
  // it, or the client sent it twice. Its grant is over.
  | { readonly kind: "agent-token-reused"; readonly client: ClientId };
