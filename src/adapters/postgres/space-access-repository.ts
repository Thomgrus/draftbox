import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  max,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { SpaceAccessRepository } from "../../application/ports/driven.ts";
import type { SpaceAccess, SpaceGrants } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceSlug, type SpaceSlug } from "../../domain/space.ts";
import { type Database, LOCK_THEN_READ, type Transaction } from "./database.ts";
import { pictureOf } from "./preview-repository.ts";
import { stored } from "./row.ts";
import {
  prototypePreviews,
  prototypes,
  prototypeVersions,
  prototypeViewers,
  spaces,
  spaceViewers,
} from "./schema.ts";

// Either the database or a transaction of it.
type Reader = Pick<Database, "query">;

async function accessOf(
  reader: Reader,
  space: SpaceSlug,
): Promise<SpaceAccess | undefined> {
  // One statement, so that the three parts are read from the same state.
  const found = await reader.query.spaces.findFirst({
    where: eq(spaces.slug, space),
    columns: { ownerEmail: true },
    with: { viewers: true, prototypeViewers: true },
  });
  if (found === undefined) return undefined;
  const shares = new Map<PrototypeId, Set<Email>>();
  for (const share of found.prototypeViewers) {
    const prototypeId = stored(parsePrototypeId(share.prototypeId));
    const shared = shares.get(prototypeId) ?? new Set();
    shares.set(prototypeId, shared.add(stored(parseEmail(share.email))));
  }
  return {
    owner: stored(parseEmail(found.ownerEmail)),
    viewers: new Set(
      found.viewers.map((viewer) => stored(parseEmail(viewer.email))),
    ),
    prototypeViewers: shares,
  };
}

async function replaceViewers(
  transaction: Transaction,
  space: SpaceSlug,
  access: SpaceGrants,
): Promise<void> {
  const viewers = [...access.viewers].map((email) => ({
    spaceSlug: space,
    email,
  }));
  const shares = [...access.prototypeViewers].flatMap(([prototypeId, emails]) =>
    [...emails].map((email) => ({ spaceSlug: space, prototypeId, email })),
  );
  await transaction
    .delete(spaceViewers)
    .where(eq(spaceViewers.spaceSlug, space));
  await transaction
    .delete(prototypeViewers)
    .where(eq(prototypeViewers.spaceSlug, space));
  // An insertion of no row is not a statement.
  if (viewers.length > 0)
    await transaction.insert(spaceViewers).values(viewers);
  if (shares.length > 0) {
    await transaction.insert(prototypeViewers).values(shares);
  }
}

export function postgresSpaceAccessRepository(
  database: Database,
): SpaceAccessRepository {
  return {
    find: (space) => accessOf(database, space),
    update: (space, change) =>
      database.transaction(async (transaction) => {
        // Holds the space until the transaction ends, so that another update
        // of the same space waits here and then reads what this one stored.
        await transaction
          .select()
          .from(spaces)
          .where(eq(spaces.slug, space))
          .for("no key update");
        const current = await accessOf(transaction, space);
        if (current === undefined) {
          return { ok: false, error: "space-not-found" };
        }
        const changed = change(current);
        if (!changed.ok) return changed;
        // A deletion of one of them holds the space, as this does.
        const shared = [...changed.value.prototypeViewers].flatMap(
          ([id, emails]) => (emails.size > 0 ? [id] : []),
        );
        const held = await transaction.$count(
          prototypes,
          and(eq(prototypes.spaceSlug, space), inArray(prototypes.id, shared)),
        );
        if (held < shared.length) {
          return { ok: false, error: "prototype-not-found" };
        }
        await replaceViewers(transaction, space, changed.value);
        return { ok: true, value: undefined };
      }, LOCK_THEN_READ),
    async rolesOf(email) {
      const viewed = database
        .select({ slug: spaceViewers.spaceSlug })
        .from(spaceViewers)
        .where(eq(spaceViewers.email, email));
      const held = await database
        .select({ slug: spaces.slug, ownerEmail: spaces.ownerEmail })
        .from(spaces)
        .where(or(eq(spaces.ownerEmail, email), inArray(spaces.slug, viewed)));
      return new Map(
        held.map((row) => [
          stored(parseSpaceSlug(row.slug)),
          row.ownerEmail === email ? "owner" : "viewer",
        ]),
      );
    },
    async sharedWith(email) {
      const viewed = database
        .select({ slug: spaceViewers.spaceSlug })
        .from(spaceViewers)
        .where(eq(spaceViewers.email, email));
      const shared = database
        .select({ slug: prototypeViewers.spaceSlug })
        .from(prototypeViewers)
        .where(eq(prototypeViewers.email, email));
      const found = await database
        .select({ slug: spaces.slug })
        .from(spaces)
        .where(
          and(
            ne(spaces.ownerEmail, email),
            or(inArray(spaces.slug, viewed), inArray(spaces.slug, shared)),
          ),
        );
      return new Set(found.map((row) => stored(parseSpaceSlug(row.slug))));
    },
    async viewableBy(email, pictures) {
      const viewed = database
        .select({ slug: spaceViewers.spaceSlug })
        .from(spaceViewers)
        .where(eq(spaceViewers.email, email));
      const shared = database
        .select({ id: prototypeViewers.prototypeId })
        .from(prototypeViewers)
        .where(eq(prototypeViewers.email, email));
      const latest = database
        .select({
          prototypeId: prototypeVersions.prototypeId,
          number: prototypeVersions.number,
          createdAt: prototypeVersions.createdAt,
        })
        .from(prototypeVersions)
        .where(eq(prototypeVersions.prototypeId, prototypes.id))
        .orderBy(desc(prototypeVersions.number))
        .limit(1)
        .as("latest");
      // In the order of a space: see lastPublishedFirst and newestFirst.
      const order = sql`${latest.createdAt} DESC, ${prototypes.createdAt} DESC, ${prototypes.id}`;
      const held = await database
        .select({
          slug: prototypes.spaceSlug,
          prototypes: count(),
          madePublic: count(prototypes.publicSince),
          last: max(latest.createdAt),
          pictured: sql<
            string[]
          >`coalesce((array_agg(${prototypes.id} ORDER BY ${order}) FILTER (WHERE ${isNotNull(prototypePreviews.prototypeId)}))[:${pictures}], '{}')`,
        })
        .from(prototypes)
        .innerJoin(spaces, eq(spaces.slug, prototypes.spaceSlug))
        .leftJoinLateral(latest, sql`true`)
        .leftJoin(prototypePreviews, pictureOf(latest))
        .where(
          or(
            eq(spaces.ownerEmail, email),
            inArray(spaces.slug, viewed),
            inArray(prototypes.id, shared),
          ),
        )
        .groupBy(prototypes.spaceSlug);
      return new Map(
        held.map((row) => [
          stored(parseSpaceSlug(row.slug)),
          {
            prototypes: row.prototypes,
            madePublic: row.madePublic,
            published:
              row.last === null
                ? undefined
                : {
                    last: row.last,
                    pictured: row.pictured.map((id) =>
                      stored(parsePrototypeId(id)),
                    ),
                  },
          },
        ]),
      );
    },
  };
}
