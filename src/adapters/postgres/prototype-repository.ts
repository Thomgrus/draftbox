import type { Pool } from "pg";
import type { PrototypeRepository } from "../../application/ports/driven.ts";
import {
  type Prototype,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import { date, type Row, rows, stored, text } from "./row.ts";

const COLUMNS = "id, space_slug, label, created_at";

function prototypeOf(row: Row): Prototype {
  return {
    id: stored(parsePrototypeId(text(row, "id"))),
    spaceId: stored(parseSpaceSlug(text(row, "space_slug"))),
    label: stored(parsePrototypeLabel(text(row, "label"))),
    createdAt: date(row, "created_at"),
  };
}

export function postgresPrototypeRepository(pool: Pool): PrototypeRepository {
  return {
    async insert(prototype) {
      const inserted = await rows(
        pool,
        `INSERT INTO prototypes (${COLUMNS})
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING
         RETURNING id`,
        [prototype.id, prototype.spaceId, prototype.label, prototype.createdAt],
      );
      return inserted.length === 0
        ? { ok: false, error: "prototype-id-taken" }
        : { ok: true, value: undefined };
    },
    async findById(id) {
      const [found] = await rows(
        pool,
        `SELECT ${COLUMNS} FROM prototypes WHERE id = $1`,
        [id],
      );
      return found === undefined ? undefined : prototypeOf(found);
    },
    async findBySpace(space) {
      const found = await rows(
        pool,
        `SELECT ${COLUMNS} FROM prototypes WHERE space_slug = $1`,
        [space],
      );
      return found.map(prototypeOf);
    },
  };
}
