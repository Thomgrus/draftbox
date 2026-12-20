import { randomInt } from "node:crypto";
import type { IdGenerator } from "../../application/ports/driven.ts";
import { parsePrototypeId } from "../../domain/prototype.ts";
import type { Result } from "../../domain/result.ts";
import { parseSpaceSlug } from "../../domain/space.ts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const LENGTH = 12;

function draw(): string {
  return Array.from({ length: LENGTH }, () =>
    ALPHABET.charAt(randomInt(ALPHABET.length)),
  ).join("");
}

function drawn<T>(parsed: Result<T, string>): T {
  if (!parsed.ok) throw new Error(`drew an id that is ${parsed.error}`);
  return parsed.value;
}

// Ids made of what draw hands over, which has to have the format of an id.
export function idsFrom(draw: () => string): IdGenerator {
  return {
    spaceSlug: () => drawn(parseSpaceSlug(draw())),
    prototypeId: () => drawn(parsePrototypeId(draw())),
  };
}

// An id is the address of a space or of a prototype, and knowing it must not
// be a way in: it is drawn from the system's source of randomness, which
// cannot be guessed, and each of its values is as likely as any other.
export const randomIds = idsFrom(draw);
