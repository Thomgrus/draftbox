import { describe, expect, test } from "vitest";
import { listSpacesSharedWithMe } from "../../src/application/list-spaces-shared-with-me.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const actor = unwrap(parseEmail("actor@example.com"));
const someoneElse = unwrap(parseEmail("someone@example.com"));
const hero = unwrap(parsePrototypeId("p1aaaaaaaaaa"));

function space(slug: string, createdAt: number): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    createdAt: new Date(createdAt),
  };
}

// The access of a space of someone else, once they let the actor into it.
function sharedBy(target: Parameters<typeof grant>[3]) {
  return unwrap(
    grant(foundSpaceAccess(someoneElse), someoneElse, actor, target),
  );
}

describe("ListSpacesSharedWithMe", () => {
  test("returns the spaces the actor was let into, whole or for one prototype, newest first, and none they own", async () => {
    const mine = space("aaaaaaaaaaa1", 5000);
    const unrelated = space("aaaaaaaaaaa2", 4000);
    const older = space("aaaaaaaaaaa3", 1000);
    const newer = space("aaaaaaaaaaa4", 3000);
    const twin = space("aaaaaaaaaaa5", 1000);
    const store = inMemoryStore({
      spaces: [
        { space: mine, access: foundSpaceAccess(actor) },
        { space: unrelated, access: foundSpaceAccess(someoneElse) },
        { space: twin, access: sharedBy({ scope: "space" }) },
        { space: older, access: sharedBy({ scope: "space" }) },
        {
          space: newer,
          access: sharedBy({ scope: "prototype", prototypeId: hero }),
        },
      ],
    });

    expect(await listSpacesSharedWithMe(store).execute({ actor })).toEqual([
      newer,
      older,
      twin,
    ]);
  });

  test("returns nothing for someone nothing is shared with", async () => {
    const store = inMemoryStore({
      spaces: [
        { space: space("aaaaaaaaaaa1", 1000), access: foundSpaceAccess(actor) },
      ],
    });

    expect(await listSpacesSharedWithMe(store).execute({ actor })).toEqual([]);
  });
});
