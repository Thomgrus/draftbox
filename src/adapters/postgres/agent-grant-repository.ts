import { and, eq, gt, isNull, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { AgentGrantRepository } from "../../application/ports/driven.ts";
import {
  AGENT_SCOPES,
  clientNameOf,
  parseClientId,
} from "../../domain/agent.ts";
import type { Database } from "./database.ts";
import { removeGrants } from "./grant-removal.ts";
import { stored } from "./row.ts";
import { authorizationGrants, authorizationTokens } from "./schema.ts";

// What the authorization server stores of a grant, of which it gives the
// name of the client itself.
const Granted = z.object({
  clientName: z.string().optional(),
  // In seconds since the epoch.
  iat: z.number(),
  // The scopes given for each resource, as OAuth spells them.
  resources: z.record(z.string(), z.string()),
});

// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresAgentGrantRepository(
  database: Database,
  now: () => SQL = () => sql`now()`,
): AgentGrantRepository {
  return {
    async usableOf(person) {
      const grants = authorizationGrants;
      const tokens = authorizationTokens;
      // What a refresh token gives lasts until the grant ends. So does
      // what a code gives, but to a client that takes no refresh token: for
      // the minute of its code, it is told until later than its access
      // token will last.
      const ends = sql`max(CASE ${tokens.kind}
        WHEN 'AccessToken' THEN ${tokens.expiresAt}
        ELSE ${grants.expiresAt} END)`;
      const rows = await database
        .select({
          client: grants.clientId,
          payload: grants.payload,
          endsAt: ends.mapWith(grants.expiresAt),
        })
        .from(grants)
        .innerJoin(tokens, eq(tokens.grantId, grants.id))
        .where(
          and(
            eq(grants.accountId, person),
            gt(grants.expiresAt, now()),
            gt(tokens.expiresAt, now()),
            isNull(tokens.consumedAt),
          ),
        )
        .groupBy(grants.id);
      return rows.map(({ client, payload, endsAt }) => {
        const { clientName, iat, resources } = Granted.parse(payload);
        const given = new Set(
          Object.values(resources).flatMap((scopes) => scopes.split(" ")),
        );
        return {
          client: stored(parseClientId(client)),
          name: clientNameOf(clientName),
          scopes: new Set(AGENT_SCOPES.filter((scope) => given.has(scope))),
          allowedAt: new Date(iat * 1000),
          endsAt,
        };
      });
    },
    revoke: (person, client) =>
      removeGrants(
        database,
        and(
          eq(authorizationGrants.accountId, person),
          eq(authorizationGrants.clientId, client),
        ),
      ),
  };
}
