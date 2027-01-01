import { expect, test } from "vitest";
import { standingOf } from "../../src/application/standing-of.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parseSpaceName, parseSpaceSlug } from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const viewer = unwrap(parseEmail("viewer@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

// The standing of someone where owner has a space, shared with viewer, and
// creators may create some.
function standing(actor: typeof owner, creators: readonly (typeof owner)[]) {
  const store = inMemoryStore({
    spaces: [
      {
        space: {
          slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
          name: unwrap(parseSpaceName("Landing pages")),
          createdAt: new Date("2026-01-01T00:00:00Z"),
        },
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, viewer, { scope: "space" }),
        ),
      },
    ],
  });
  return standingOf({
    ...store,
    creators: { includes: (email) => creators.includes(email) },
  }).execute({ actor });
}

test.each([
  [
    "creator for who may create spaces and has none",
    stranger,
    [stranger],
    "creator",
  ],
  ["creator for who may create spaces and has some", owner, [owner], "creator"],
  ["owner for who has a space and may create none", owner, [], "owner"],
  ["neither for who was only let into a space", viewer, [], "neither"],
  ["neither for who has nothing", stranger, [owner], "neither"],
] as const)("StandingOf is %s", async (_, actor, creators, expected) => {
  expect(await standing(actor, creators)).toBe(expected);
});
