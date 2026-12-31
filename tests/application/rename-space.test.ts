import { describe, expect, test } from "vitest";
import { renameSpace } from "../../src/application/rename-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const member = unwrap(parseEmail("member@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

const landing: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
  createdAt: new Date("2026-01-01T00:00:00Z"),
};
const missing = unwrap(parseSpaceSlug("zzzzzzzzzzzz"));

const notFound = { ok: false, error: "space-not-found" };

function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, member, { scope: "space" }),
        ),
      },
    ],
  });
  const rename = renameSpace(store);
  return {
    store,
    renameAs: (actor: Email, name: string, space = landing.slug) =>
      rename.execute({ actor, space, name }),
    stored: async () => (await store.spaces.findBySlugs([landing.slug]))[0],
  };
}

describe("RenameSpace", () => {
  test("lets the owner give the space another name, without the spaces around it", async () => {
    const { renameAs, stored } = setup();

    const renamed = await renameAs(owner, "  Customers  ");

    expect(renamed).toEqual({ ok: true, value: undefined });
    expect(await stored()).toEqual({ ...landing, name: "Customers" });
  });

  test.each(["", "   ", "\u200b", "a\tb", "x".repeat(101)])(
    "refuses the owner the name %j, and keeps the name the space has",
    async (name) => {
      const { renameAs, stored } = setup();

      const renamed = await renameAs(owner, name);

      expect(renamed).toEqual({ ok: false, error: "invalid-space-name" });
      expect(await stored()).toEqual(landing);
    },
  );

  test("reads as a missing space for anyone but its owner, whatever the name, and for a space that is not", async () => {
    const { renameAs, stored } = setup();

    expect(await renameAs(member, "Customers")).toEqual(notFound);
    expect(await renameAs(stranger, "Customers")).toEqual(notFound);
    expect(await renameAs(member, "   ")).toEqual(notFound);
    expect(await renameAs(owner, "Customers", missing)).toEqual(notFound);
    expect(await stored()).toEqual(landing);
  });

  test("reads a space gone by the time it is renamed as a missing space", async () => {
    const { store } = setup();
    const rename = renameSpace({
      access: store.access,
      journal: store.journal,
      spaces: { rename: async () => false },
    });

    expect(
      await rename.execute({
        actor: owner,
        space: landing.slug,
        name: "Customers",
      }),
    ).toEqual(notFound);
  });
});
