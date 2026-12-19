import type { Pool, PoolClient } from "pg";
import type { SpaceAccessRepository } from "../../application/ports/driven.ts";
import type { SpaceAccess } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import { type PrototypeId, parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceSlug, type SpaceSlug } from "../../domain/space.ts";
import { stored } from "./row.ts";
import {
  accessOfSpace,
  deletePrototypeViewers,
  deleteSpaceViewers,
  insertPrototypeViewers,
  insertSpaceViewers,
  lockSpace,
  rolesOf,
  setOwner,
} from "./space-access.queries.ts";
import { transaction } from "./transaction.ts";

async function accessOf(
  database: Pool | PoolClient,
  space: SpaceSlug,
): Promise<SpaceAccess | undefined> {
  let owner: Email | undefined;
  const viewers = new Set<Email>();
  const prototypeViewers = new Map<PrototypeId, Set<Email>>();
  for (const row of await accessOfSpace.run({ space }, database)) {
    const email = stored(parseEmail(row.email));
    if (row.prototype_id !== null) {
      const prototypeId = stored(parsePrototypeId(row.prototype_id));
      const shared = prototypeViewers.get(prototypeId) ?? new Set();
      prototypeViewers.set(prototypeId, shared.add(email));
    } else if (row.kind === "owner") {
      owner = email;
    } else {
      viewers.add(email);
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
  await setOwner.run({ space, owner: access.owner }, client);
  await deleteSpaceViewers.run({ space }, client);
  await insertSpaceViewers.run({ space, emails: [...access.viewers] }, client);
  await deletePrototypeViewers.run({ space }, client);
  await insertPrototypeViewers.run(
    {
      space,
      prototypeIds: shares.map((share) => share.prototypeId),
      emails: shares.map((share) => share.email),
    },
    client,
  );
}

export function postgresSpaceAccessRepository(
  pool: Pool,
): SpaceAccessRepository {
  return {
    find: (space) => accessOf(pool, space),
    update: (space, change) =>
      transaction(pool, async (client) => {
        await lockSpace.run({ space }, client);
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
      const held = await rolesOf.run({ email }, pool);
      return new Map(
        held.map((row) => [
          stored(parseSpaceSlug(row.slug)),
          row.owner_email === email ? "owner" : "viewer",
        ]),
      );
    },
  };
}
