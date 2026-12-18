import { describe, expect, test } from "vitest";
import { createSpace } from "../../src/application/create-space.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const creator = unwrap(parseEmail("creator@example.com"));
const other = unwrap(parseEmail("other@example.com"));
const outsider = unwrap(parseEmail("outsider@example.com"));
const slug = unwrap(parseSpaceSlug("k3x9q2m7a1b4"));
const now = new Date("2026-01-01T00:00:00Z");

function setup() {
  const store = inMemoryStore();
  const create = createSpace({
    creators: { includes: (actor) => actor !== outsider },
    ids: { spaceSlug: () => slug },
    clock: { now: () => now },
    spaces: store.spaces,
  });
  const list = listMySpaces(store);
  return {
    create,
    spacesOf: (actor: typeof creator) => list.execute({ actor }),
  };
}

describe("CreateSpace", () => {
  test("creates a space owned by an allowed creator", async () => {
    const { create, spacesOf } = setup();
    const expected = { slug, name: "Landing pages", createdAt: now };

    const result = await create.execute({
      actor: creator,
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: true, value: expected });
    expect(await spacesOf(creator)).toEqual([expected]);
  });

  test("refuses an actor outside the creator allowlist and creates nothing", async () => {
    const { create, spacesOf } = setup();

    const result = await create.execute({
      actor: outsider,
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: false, error: "creator-not-allowed" });
    expect(await spacesOf(outsider)).toEqual([]);
  });

  test("refuses an invalid name and creates nothing", async () => {
    const { create, spacesOf } = setup();

    const result = await create.execute({ actor: creator, name: "   " });

    expect(result).toEqual({ ok: false, error: "invalid-space-name" });
    expect(await spacesOf(creator)).toEqual([]);
  });

  test("refuses a slug that is already taken and grants nothing on it", async () => {
    const { create, spacesOf } = setup();
    await create.execute({ actor: creator, name: "Landing pages" });

    const result = await create.execute({ actor: other, name: "Pricing" });

    expect(result).toEqual({ ok: false, error: "slug-taken" });
    expect(await spacesOf(other)).toEqual([]);
  });
});
