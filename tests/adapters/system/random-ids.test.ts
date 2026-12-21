import { describe, expect, test } from "vitest";
import { InvalidDrawError } from "../../../src/adapters/system/drawn.ts";
import { idsFrom, randomIds } from "../../../src/adapters/system/random-ids.ts";
import { parsePrototypeId } from "../../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../../src/domain/space.ts";

const DRAWS = 1000;

describe("random ids", () => {
  function allValidAndDifferent<Id extends string>(
    draw: () => Id,
    parse: (input: string) => { readonly ok: boolean },
  ) {
    const ids = Array.from({ length: DRAWS }, draw);
    return ids.every((id) => parse(id).ok) && new Set(ids).size === DRAWS;
  }

  test("draws space slugs that are valid and all different", () => {
    expect(allValidAndDifferent(randomIds.spaceSlug, parseSpaceSlug)).toBe(
      true,
    );
  });

  test("draws prototype ids that are valid and all different", () => {
    expect(allValidAndDifferent(randomIds.prototypeId, parsePrototypeId)).toBe(
      true,
    );
  });

  test("draws every letter and digit", () => {
    const characters = Array.from({ length: DRAWS }, randomIds.spaceSlug)
      .join("")
      .split("");

    expect([...new Set(characters)].sort().join("")).toBe(
      "0123456789abcdefghijklmnopqrstuvwxyz",
    );
  });

  test("refuses to hand over a draw that has not the format of an id", () => {
    const ids = idsFrom(() => "not an id");

    expect(ids.spaceSlug).toThrow(InvalidDrawError);
    expect(ids.prototypeId).toThrow(InvalidDrawError);
  });
});
