import { hash } from "node:crypto";
import { and, eq, gt, isNull, notExists, type SQL, sql } from "drizzle-orm";
import {
  type Adapter,
  type AdapterPayload,
  type Configuration,
  errors,
} from "oidc-provider";
import { UsedAgain } from "../authorization-server/used-again.ts";
import type { Database } from "./database.ts";
import { guarded, PostgresRefusal, withoutValues } from "./failure.ts";
import { removeGrants } from "./grant-removal.ts";
import {
  authorizationGrants,
  authorizationSessions,
  authorizationTokens,
} from "./schema.ts";

// The authorization server asked its storage for what nothing it is set up
// to do here needs: a kind that is not stored, or a way to find one that
// only another kind has.
export class NotStoredError extends Error {}

function refuse(): Promise<never> {
  return Promise.reject(new NotStoredError());
}

const nothing: Adapter = {
  upsert: refuse,
  find: refuse,
  findByUserCode: refuse,
  findByUid: refuse,
  consume: refuse,
  destroy: refuse,
  revokeByGrantId: refuse,
};

// What oidc-provider does unless it is told not to, and stores in kinds
// that are not kept here: a configuration that uses this storage takes
// these as they are.
export const WITHOUT_UNSTORED_KINDS = {
  pushedAuthorizationRequests: { enabled: false },
  dPoP: { enabled: false },
} satisfies Configuration["features"];

// What a session found by its uid is handed back under, for want of its
// id, which no row has: nothing is stored or destroyed under it, so that
// the server cannot go on with a session it found that way as if it were
// the one of a browser.
const NO_ID = "found by its uid";

// What Postgres names the refusal of a row that depends on one it does not
// have.
const FOREIGN_KEY_VIOLATION = "23503";

// Whether Postgres refused a code or a token for want of its grant.
function withoutGrant(error: unknown): boolean {
  const failure = withoutValues(error);
  return (
    failure instanceof PostgresRefusal && failure.code === FOREIGN_KEY_VIOLATION
  );
}

// What a row is stored under, for an id that whoever sends it is answered
// with. Worked out here and not by the database, which then never reads
// the id, in a query or in what it logs of one.
const hashed = (id: string) => hash("sha256", id, "hex");

type Stored = { readonly payload: { readonly [key: string]: unknown } };

// What the server handed over, with the id that the row leaves out.
function handed(
  row: Stored | undefined,
  id: string,
): AdapterPayload | undefined {
  return row && { ...row.payload, jti: id };
}

// What a request says of the session of its browser, without the cookie
// that opens that session: the server writes it there and never reads it
// back.
function withoutCookie({
  cookie: _,
  ...session
}: NonNullable<AdapterPayload["session"]>) {
  return session;
}

// The storage of oidc-provider, as its adapter option takes it, for what
// an agent that calls for someone needs: grants, their codes and tokens,
// and what the server keeps of a browser. Clients are not stored: each is
// read from the document its id is the address of.
//
// now is the instant the database reads on its clock, as it is written in
// a query: the same clock ends a row, whichever instance stored it.
export function postgresAuthorizationAdapter(
  database: Database,
  now: () => SQL = () => sql`now()`,
): (kind: string) => Adapter {
  // Nothing is kept for ever: Postgres refuses a row with no end.
  const end = (expiresIn: number | undefined) =>
    sql`${now()} + make_interval(secs => ${expiresIn ?? null})`;

  async function revoke(grantId: string) {
    await removeGrants(database, eq(authorizationGrants.id, grantId));
  }

  const grants: Adapter = {
    ...nothing,
    // The row stays in place when it is stored again, and so do the codes
    // and tokens that depend on it.
    async upsert(id, { jti: _, ...payload }, expiresIn) {
      const expiresAt = end(expiresIn);
      await database
        .insert(authorizationGrants)
        .values({ id, payload, expiresAt })
        .onConflictDoUpdate({
          target: authorizationGrants.id,
          set: { payload, expiresAt },
        });
    },
    async find(id) {
      const [row] = await database
        .select()
        .from(authorizationGrants)
        .where(
          and(
            eq(authorizationGrants.id, id),
            gt(authorizationGrants.expiresAt, now()),
          ),
        );
      return handed(row, id);
    },
    destroy: revoke,
  };

  function tokens(
    kind: (typeof authorizationTokens.kind.enumValues)[number],
  ): Adapter {
    const at = (id: string) =>
      and(
        eq(authorizationTokens.kind, kind),
        eq(authorizationTokens.id, hashed(id)),
      );
    return {
      ...nothing,
      async upsert(id, { jti: _, ...payload }, expiresIn) {
        const expiresAt = end(expiresIn);
        await database
          .insert(authorizationTokens)
          .values({ kind, id: hashed(id), payload, expiresAt })
          .onConflictDoUpdate({
            target: [authorizationTokens.kind, authorizationTokens.id],
            set: { payload, expiresAt },
          })
          // The grant was revoked or ended since the server read it: the
          // request gets no token, as it would have a moment later.
          .catch((error: unknown) => {
            throw withoutGrant(error) ? new errors.InvalidGrant() : error;
          });
      },
      async find(id) {
        const [row] = await database
          .select()
          .from(authorizationTokens)
          .where(and(at(id), gt(authorizationTokens.expiresAt, now())));
        return (
          row && {
            ...handed(row, id),
            consumed: row.consumedAt && row.consumedAt.getTime() / 1000,
          }
        );
      },
      // One statement: of several that use the same code or refresh token
      // up at once, having each read it unused, one does. The others end
      // the grant, as the server does for one it reads used, and fail, so
      // that the server answers them with no token. So does one whose row
      // is gone, with no grant left to end.
      async consume(id) {
        const used = database.$with("used").as(
          database
            .update(authorizationTokens)
            .set({ consumedAt: now() })
            .where(and(at(id), isNull(authorizationTokens.consumedAt)))
            .returning({ id: authorizationTokens.id }),
        );
        const ended = database.$with("ended").as(
          database
            .delete(authorizationGrants)
            .where(
              and(
                eq(
                  authorizationGrants.id,
                  database
                    .select({ id: authorizationTokens.grantId })
                    .from(authorizationTokens)
                    .where(at(id)),
                ),
                notExists(database.select().from(used)),
              ),
            )
            .returning({ id: authorizationGrants.id }),
        );
        const [found] = await database
          .with(used, ended)
          .select({ used: used.id, ended: ended.id })
          .from(authorizationTokens)
          .leftJoin(used, eq(used.id, authorizationTokens.id))
          .leftJoin(ended, eq(ended.id, authorizationTokens.grantId))
          .where(at(id));
        if (found?.used) return;
        // One of the others ends the grant, and tells that it did.
        throw found?.ended ? new UsedAgain() : new errors.InvalidGrant();
      },
      async destroy(id) {
        await database.delete(authorizationTokens).where(at(id));
      },
      // The grant goes too, whichever kind the server asks it of: nothing
      // of a grant that was revoked is left to give a token.
      revokeByGrantId: revoke,
    };
  }

  function sessions(
    kind: (typeof authorizationSessions.kind.enumValues)[number],
  ): Adapter {
    const ofKind = eq(authorizationSessions.kind, kind);
    const live = () => gt(authorizationSessions.expiresAt, now());
    const at = (id: string) =>
      and(ofKind, eq(authorizationSessions.id, hashed(id)));
    return {
      ...nothing,
      async upsert(id, { jti: _, session, ...rest }, expiresIn) {
        if (id === NO_ID) throw new NotStoredError();
        const payload = { ...rest, session: session && withoutCookie(session) };
        const expiresAt = end(expiresIn);
        await database
          .insert(authorizationSessions)
          .values({ kind, id: hashed(id), payload, expiresAt })
          .onConflictDoUpdate({
            target: [authorizationSessions.kind, authorizationSessions.id],
            set: { payload, expiresAt },
          });
      },
      async find(id) {
        const [row] = await database
          .select()
          .from(authorizationSessions)
          .where(and(at(id), live()));
        return handed(row, id);
      },
      async findByUid(uid) {
        const [row] = await database
          .select()
          .from(authorizationSessions)
          .where(and(ofKind, eq(authorizationSessions.uid, uid), live()))
          .limit(1);
        return handed(row, NO_ID);
      },
      async destroy(id) {
        if (id === NO_ID) throw new NotStoredError();
        await database.delete(authorizationSessions).where(at(id));
      },
    };
  }

  // Each method fails with none of the values of its query, which are ids
  // and what the server stores.
  return (kind) => {
    switch (kind) {
      case "Grant":
        return guarded(grants);
      case "AuthorizationCode":
      case "AccessToken":
      case "RefreshToken":
        return guarded(tokens(kind));
      case "Session":
      case "Interaction":
        return guarded(sessions(kind));
      case "Client":
        return { ...nothing, find: async () => undefined };
      default:
        return nothing;
    }
  };
}
