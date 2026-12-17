import { describe, expect, test } from "vitest";
import { createSpace } from "../../src/application/create-space.ts";
import type { AccessGrant } from "../../src/domain/access.ts";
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
const other = email("other@example.com");
const outsider = email("outsider@example.com");
const slug = spaceSlug("k3x9q2m7a1b4");
const now = new Date("2026-01-01T00:00:00Z");
const creatorOwnsSlug: AccessGrant = {
  email: creator,
  scope: "space",
  space: slug,
  role: "owner",
};

function setup() {
  const saved: Space[] = [];
  const grants: AccessGrant[] = [];
  const useCase = createSpace({
    creators: { includes: (actor) => actor !== outsider },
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
    access: {
      save: async (grant) => {
        grants.push(grant);
      },
    },
  });
  return { useCase, saved, grants };
}

describe("CreateSpace", () => {
  test("creates and saves a space owned by an allowed creator", async () => {
    const { useCase, saved, grants } = setup();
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
    expect(grants).toEqual([creatorOwnsSlug]);
  });

  test("refuses an actor outside the creator allowlist and saves nothing", async () => {
    const { useCase, saved, grants } = setup();

    const result = await useCase.execute({
      actor: outsider,
      name: "Landing pages",
    });

    expect(result).toEqual({ ok: false, error: "creator-not-allowed" });
    expect(saved).toEqual([]);
    expect(grants).toEqual([]);
  });

  test("refuses an invalid name and saves nothing", async () => {
    const { useCase, saved, grants } = setup();

    const result = await useCase.execute({ actor: creator, name: "   " });

    expect(result).toEqual({ ok: false, error: "invalid-space-name" });
    expect(saved).toEqual([]);
    expect(grants).toEqual([]);
  });

  test("refuses a slug that is already taken and grants nothing on it", async () => {
    const { useCase, grants } = setup();
    await useCase.execute({ actor: creator, name: "Landing pages" });

    const result = await useCase.execute({ actor: other, name: "Pricing" });

    expect(result).toEqual({ ok: false, error: "slug-taken" });
    expect(grants).toEqual([creatorOwnsSlug]);
  });
});
