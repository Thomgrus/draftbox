import type { AgentScope, ClientId, ClientName } from "./agent.ts";

// What a person gave a client, at one time they allowed it or, once put
// together, at all of them.
export type AgentGrant = {
  readonly client: ClientId;
  // What the client called itself when the person allowed it.
  readonly name: ClientName | undefined;
  readonly scopes: ReadonlySet<AgentScope>;
  // When they last did.
  readonly allowedAt: Date;
  // When the client can do nothing more with it.
  readonly endsAt: Date;
};

// What two grants of one client give together.
function together(latest: AgentGrant, earlier: AgentGrant): AgentGrant {
  const ends = [latest, earlier].map(({ endsAt }) => endsAt.getTime());
  return {
    ...latest,
    scopes: latest.scopes.union(earlier.scopes),
    endsAt: new Date(Math.max(...ends)),
  };
}

// The grants of a person as one for each client, the last allowed first,
// then by client. A client gets a grant each time it is allowed, on another
// computer or anew, and nothing tells the person which is which.
export function byClient(grants: readonly AgentGrant[]): readonly AgentGrant[] {
  const latestFirst = grants.toSorted(
    (a, b) =>
      b.allowedAt.getTime() - a.allowedAt.getTime() ||
      a.client.localeCompare(b.client),
  );
  const held = Map.groupBy(latestFirst, ({ client }) => client);
  return [...held.values()].map((each) => each.reduce(together));
}
