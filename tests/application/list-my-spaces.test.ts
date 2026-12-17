import { expect, test } from "vitest";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const other = unwrap(parseEmail("other@example.com"));

function space(slug: string, spaceOwner: typeof owner): Space {
  return {
    slug: unwrap(parseSpaceSlug(slug)),
    name: unwrap(parseSpaceName("Landing pages")),
    owner: spaceOwner,
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
}

test("ListMySpaces returns only the spaces the actor owns", async () => {
  const mine = [space("aaaaaaaaaaa1", owner), space("aaaaaaaaaaa2", owner)];
  const stored = [...mine, space("bbbbbbbbbbb1", other)];
  const useCase = listMySpaces({
    spaces: {
      listByOwner: async (email) => stored.filter((s) => s.owner === email),
    },
  });

  expect(await useCase.execute({ actor: owner })).toEqual(mine);
});
