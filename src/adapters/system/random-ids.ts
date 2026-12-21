import { randomInt } from "node:crypto";
import type { IdGenerator } from "../../application/ports/driven.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceSlug } from "../../domain/space.ts";
import { drawn } from "./drawn.ts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const LENGTH = 12;

function draw(): string {
  return Array.from({ length: LENGTH }, () =>
    ALPHABET.charAt(randomInt(ALPHABET.length)),
  ).join("");
}

// Ids made of what draw hands over, which has to have the format of an id.
export function idsFrom(draw: () => string): IdGenerator {
  return {
    spaceSlug: () => drawn(parseSpaceSlug(draw())),
    prototypeId: () => drawn(parsePrototypeId(draw())),
  };
}

// An id is part of an address. Drawn from the system's source of randomness,
// the ids in use cannot be listed by guessing.
export const randomIds = idsFrom(draw);
