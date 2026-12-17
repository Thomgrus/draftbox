import { describe, expect, test } from "vitest";
import { createSpace } from "../../src/application/create-space.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceSlug,
  type Space,
  type SpaceSlug,
} from "../../src/domain/space.ts";

function email(input: string): Email {
  const result = parseEmail(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function spaceSlug(input: string): SpaceSlug {
  const result = parseSpaceSlug(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const creator = email("creator@example.com");
const outsider = email("outsider@example.com");
const slug = spaceSlug("k3x9q2m7a1b4");
const now = new Date("2026-01-01T00:00:00Z");

function setup() {
  const saved: Space[] = [];
  const useCase = createSpace({
    creators: { includes: (actor) => actor === creator },
    ids: { spaceSlug: () => slug },
    clock: { now: () => now },
    spaces: {
      insert: async (space) => {
        if (saved.some((existing) => existing.slug === space.slug)) {
          return { ok: false, error: "slug-taken" };
        }
        saved.push(space);
        return { ok: true, value: undefined };
      },
    },
  });
  return { useCase, saved };
}

describe("CreateSpace", () => {
  test("creates and saves a space owned by an allowed creator", async () => {
    const { useCase, saved } = setup();
    const expected = {
      slug,
      name: "Landing pages",
      owner: creator,
      createdAt: now,
    };

    const result = await useCase.execute({
      actor: creator,
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: true, value: expected });
    expect(saved).toEqual([expected]);
  });

  test("refuses an actor outside the creator allowlist and saves nothing", async () => {
    const { useCase, saved } = setup();

    const result = await useCase.execute({
      actor: outsider,
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: false, error: "creator-not-allowed" });
    expect(saved).toEqual([]);
  });

  test("refuses an invalid name and saves nothing", async () => {
    const { useCase, saved } = setup();

    const result = await useCase.execute({ actor: creator, name: "   " });

    expect(result).toEqual({ ok: false, error: "invalid-space-name" });
    expect(saved).toEqual([]);
  });

  test("refuses a slug that is already taken", async () => {
    const { useCase } = setup();
    await useCase.execute({ actor: creator, name: "Landing pages" });

    const result = await useCase.execute({ actor: creator, name: "Pricing" });

    expect(result).toEqual({ ok: false, error: "slug-taken" });
  });
});
