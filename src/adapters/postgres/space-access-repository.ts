import type { Pool, PoolClient } from "pg";
import type { SpaceAccessRepository } from "../../application/ports/driven.ts";
import type { Role, SpaceAccess } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceSlug, type SpaceSlug } from "../../domain/space.ts";
import { type Row, rows, stored, text } from "./row.ts";
import { transaction } from "./transaction.ts";

// One statement, so that the three parts are read from the same state.
const ACCESS_OF_SPACE = `
  SELECT 'owner' AS kind, owner_email AS email, NULL AS prototype_id
  FROM spaces WHERE slug = $1
  UNION ALL
  SELECT 'viewer', email, NULL FROM space_viewers WHERE space_slug = $1
  UNION ALL
  SELECT 'prototype-viewer', email, prototype_id
  FROM prototype_viewers WHERE space_slug = $1`;

async function accessOf(
  database: Pool | PoolClient,
  space: SpaceSlug,
): Promise<SpaceAccess | undefined> {
  let owner: Email | undefined;
  const viewers = new Set<Email>();
  const prototypeViewers = new Map<PrototypeId, Set<Email>>();
  for (const row of await rows(database, ACCESS_OF_SPACE, [space])) {
    const email = stored(parseEmail(text(row, "email")));
    const kind = text(row, "kind");
    if (kind === "owner") {
      owner = email;
    } else if (kind === "viewer") {
      viewers.add(email);
    } else {
      const prototypeId = stored(parsePrototypeId(text(row, "prototype_id")));
      const shared = prototypeViewers.get(prototypeId) ?? new Set();
      prototypeViewers.set(prototypeId, shared.add(email));
    }
  }
  return owner === undefined ? undefined : { owner, viewers, prototypeViewers };
}

async function replaceAccess(
  client: PoolClient,
  space: SpaceSlug,
  access: SpaceAccess,
): Promise<void> {
  const shares = [...access.prototypeViewers].flatMap(([prototypeId, emails]) =>
    [...emails].map((email) => ({ prototypeId, email })),
  );
  await rows(client, "UPDATE spaces SET owner_email = $2 WHERE slug = $1", [
    space,
    access.owner,
  ]);
  await rows(client, "DELETE FROM space_viewers WHERE space_slug = $1", [
    space,
  ]);
  await rows(
    client,
    `INSERT INTO space_viewers (space_slug, email)
     SELECT $1, unnest($2::text[])`,
    [space, [...access.viewers]],
  );
  await rows(client, "DELETE FROM prototype_viewers WHERE space_slug = $1", [
    space,
  ]);
  await rows(
    client,
    `INSERT INTO prototype_viewers (space_slug, prototype_id, email)
     SELECT $1, * FROM unnest($2::text[], $3::text[])`,
    [
      space,
      shares.map((share) => share.prototypeId),
      shares.map((share) => share.email),
    ],
  );
}

function roleOf(row: Row): Role {
  return text(row, "role") === "owner" ? "owner" : "viewer";
}

export function postgresSpaceAccessRepository(
  pool: Pool,
): SpaceAccessRepository {
  return {
    find: (space) => accessOf(pool, space),
    update: (space, change) =>
      transaction(pool, async (client) => {
        // Holds the space until the transaction ends, so that another update
        // of the same space waits here and then reads what this one stored.
        await rows(
          client,
          "SELECT FROM spaces WHERE slug = $1 FOR NO KEY UPDATE",
          [space],
        );
        const current = await accessOf(client, space);
        if (current === undefined) {
          return { ok: false, error: "space-not-found" };
        }
        const changed = change(current);
        if (!changed.ok) return changed;
        await replaceAccess(client, space, changed.value);
        return { ok: true, value: undefined };
      }),
    async rolesOf(email) {
      const held = await rows(
        pool,
        `SELECT slug,
           CASE WHEN owner_email = $1 THEN 'owner' ELSE 'viewer' END AS role
         FROM spaces
         WHERE owner_email = $1 OR slug IN (
           SELECT space_slug FROM space_viewers WHERE email = $1
         )`,
        [email],
      );
      return new Map(
        held.map((row) => [
          stored(parseSpaceSlug(text(row, "slug"))),
          roleOf(row),
        ]),
      );
    },
  };
}
