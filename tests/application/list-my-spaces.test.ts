import { describe, expect, test } from "vitest";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const actor = unwrap(parseEmail("actor@example.com"));
const someoneElse = unwrap(parseEmail("someone@example.com"));

function space(slug: string): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

const mine = space("aaaaaaaaaaa1");
const viewed = space("aaaaaaaaaaa2");
const unrelated = space("aaaaaaaaaaa3");

describe("ListMySpaces", () => {
  test("returns the spaces the actor owns, not those they only view", async () => {
    const store = inMemoryStore({
      spaces: [
        { space: mine, access: foundSpaceAccess(actor) },
        {
          space: viewed,
          access: unwrap(
            grant(foundSpaceAccess(someoneElse), someoneElse, actor, {
              scope: "space",
            }),
          ),
        },
        { space: unrelated, access: foundSpaceAccess(someoneElse) },
      ],
    });

    expect(await listMySpaces(store).execute({ actor })).toEqual([mine]);
  });

  test("lists the newest space first, and spaces of one date by slug", async () => {
    const older = { ...space("bbbbbbbbbbb1"), createdAt: new Date(1000) };
    const newer = { ...space("bbbbbbbbbbb2"), createdAt: new Date(3000) };
    const twinA = { ...space("bbbbbbbbbbb3"), createdAt: new Date(2000) };
    const twinB = { ...space("bbbbbbbbbbb4"), createdAt: new Date(2000) };
    const store = inMemoryStore({
      spaces: [twinB, older, newer, twinA].map((owned) => ({
        space: owned,
        access: foundSpaceAccess(actor),
      })),
    });

    expect(await listMySpaces(store).execute({ actor })).toEqual([
      newer,
      twinA,
      twinB,
      older,
    ]);
  });
});
