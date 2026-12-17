import { describe, expect, test } from "vitest";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import type { AccessGrant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";

const actor = unwrap(parseEmail("actor@example.com"));
const owner = unwrap(parseEmail("owner@example.com"));

function space(slug: string): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    owner,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const mine = space("aaaaaaaaaaa1");
const viewed = space("aaaaaaaaaaa2");
const stored = [mine, viewed];

function listFor(grants: AccessGrant[]) {
  return listMySpaces({
    spaces: {
      findBySlugs: async (slugs) =>
        stored.filter((s) => slugs.includes(s.slug)),
    },
    access: {
      listByEmail: async (email) => grants.filter((g) => g.email === email),
    },
  }).execute({ actor });
}

describe("ListMySpaces", () => {
  test("returns a space the actor owns", async () => {
    const result = await listFor([
      { email: actor, scope: "space", space: mine.slug, role: "owner" },
    ]);

    expect(result).toEqual([mine]);
  });

  test("leaves out a space the actor can only view", async () => {
    const result = await listFor([
      { email: actor, scope: "space", space: viewed.slug, role: "viewer" },
    ]);

    expect(result).toEqual([]);
  });
});
