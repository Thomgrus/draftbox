import type { Pool } from "pg";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import {
  findPrototypeById,
  findPrototypesBySpace,
  type IFindPrototypeByIdResult,
  insertPrototype,
} from "./prototype.queries.ts";
import { stored } from "./row.ts";

function prototypeOf(row: IFindPrototypeByIdResult): Prototype {
  return {
    id: stored(parsePrototypeId(row.id)),
    spaceId: stored(parseSpaceSlug(row.space_slug)),
    label: stored(parsePrototypeLabel(row.label)),
    createdAt: row.created_at,
  };
}

export function postgresPrototypeRepository(pool: Pool): PrototypeRepository {
  return {
    async insert(prototype) {
      const inserted = await insertPrototype.run(
        {
          id: prototype.id,
          spaceSlug: prototype.spaceId,
          label: prototype.label,
          createdAt: prototype.createdAt,
        },
        pool,
      );
      return inserted.length === 0
        ? { ok: false, error: "prototype-id-taken" }
        : { ok: true, value: undefined };
    },
    async findById(id) {
      const [found] = await findPrototypeById.run({ id }, pool);
      return found === undefined ? undefined : prototypeOf(found);
    },
    async findBySpace(space) {
      const found = await findPrototypesBySpace.run({ space }, pool);
      return found.map(prototypeOf);
    },
  };
}
