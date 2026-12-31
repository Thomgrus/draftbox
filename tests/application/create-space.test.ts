import { describe, expect, test } from "vitest";
import { createSpace } from "../../src/application/create-space.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import {
  allowed,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const creator = unwrap(parseEmail("creator@example.com"));
const other = unwrap(parseEmail("other@example.com"));
const outsider = unwrap(parseEmail("outsider@example.com"));
const slug = unwrap(parseSpaceSlug("k3x9q2m7a1b4"));
const now = new Date("2026-01-01T00:00:00Z");

// An agent that someone allowed to publish, and no more.
const agentOf = (person: typeof creator) =>
  unwrap(
    allowed(
      {
        person,
        client: unwrap(parseClientId("https://agent.example/client.json")),
        grant: unwrap(parseGrantId("approval-1")),
        scopes: new Set(["publish"]),
      },
      "publish",
    ),
  );

function setup(spaceSlug = () => slug, store = inMemoryStore()) {
  const create = createSpace({
    creators: { includes: (actor) => actor !== outsider },
    ids: { spaceSlug },
    clock: { now: () => now },
    spaces: store.spaces,
    journal: store.journal,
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

  test("creates a space for the person an agent acts for, and for nobody else", async () => {
    const { create, spacesOf } = setup();

    const result = await create.execute({
      actor: agentOf(creator),
      name: "Landing pages",
    });

    const expected = { slug, name: "Landing pages", createdAt: now };
    expect(result).toEqual({ ok: true, value: expected });
    expect(await spacesOf(creator)).toEqual([expected]);
    expect(await spacesOf(other)).toEqual([]);
  });

  test("refuses the agent of someone outside the creator allowlist and creates nothing", async () => {
    const { create, spacesOf } = setup();

    const result = await create.execute({
      actor: agentOf(outsider),
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: false, error: "creator-not-allowed" });
    expect(await spacesOf(outsider)).toEqual([]);
  });

  test.each(["   ", "\u200b", "\u3164 \u2800"])(
    "refuses the name %j and creates nothing",
    async (name) => {
      const { create, spacesOf } = setup();

      const result = await create.execute({ actor: creator, name });

      expect(result).toEqual({ ok: false, error: "invalid-space-name" });
      expect(await spacesOf(creator)).toEqual([]);
    },
  );

  test("refuses a slug that is already taken and grants nothing on it", async () => {
    const { create, spacesOf } = setup();
    await create.execute({ actor: creator, name: "Landing pages" });

    const result = await create.execute({ actor: other, name: "Pricing" });

    expect(result).toEqual({ ok: false, error: "slug-taken" });
    expect(await spacesOf(other)).toEqual([]);
  });

  test("refuses a 51st space to someone who owns 50, their agent included, not to someone else", async () => {
    let count = 0;
    const { create, spacesOf } = setup(() => {
      count += 1;
      return unwrap(parseSpaceSlug(`space${count}`.padEnd(12, "x")));
    });
    for (let index = 0; index < 50; index += 1) {
      await create.execute({ actor: creator, name: "Landing pages" });
    }

    const refused = await create.execute({ actor: creator, name: "Pricing" });
    const throughAgent = await create.execute({
      actor: agentOf(creator),
      name: "Pricing",
    });
    const accepted = await create.execute({ actor: other, name: "Pricing" });

    expect(refused).toEqual({ ok: false, error: "too-many-spaces" });
    expect(throughAgent).toEqual({ ok: false, error: "too-many-spaces" });
    expect(await spacesOf(creator)).toHaveLength(50);
    expect(accepted.ok).toBe(true);
  });
});
