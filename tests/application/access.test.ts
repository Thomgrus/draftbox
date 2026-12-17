import { describe, expect, test } from "vitest";
import { canViewDraft } from "../../src/application/can-view-draft.ts";
import type { AccessGrant } from "../../src/domain/access.ts";
import type { Draft, DraftId } from "../../src/domain/draft.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const viewer = unwrap(parseEmail("viewer@example.com"));
const space: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
  owner,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};
const draft: Draft = {
  id: "draft-1" as DraftId,
  spaceId: space.slug,
  label: "Hero v2",
  source: "upload",
  files: [],
  createdAt: new Date("2026-01-02T00:00:00Z"),
};
const orphanDraft: Draft = {
  ...draft,
  id: "draft-orphan" as DraftId,
  spaceId: unwrap(parseSpaceSlug("zzzzzzzzzzzz")),
};

function setup(grants: AccessGrant[] = []) {
  const spaces = [space];
  const drafts = [draft, orphanDraft];
  const deps = {
    spaces: {
      findBySlug: async (slug: Space["slug"]) =>
        spaces.find((s) => s.slug === slug),
    },
    drafts: {
      findById: async (id: DraftId) => drafts.find((d) => d.id === id),
    },
    access: {
      listByEmail: async (email: typeof viewer) =>
        grants.filter((g) => g.email === email),
    },
  };
  return { view: canViewDraft(deps) };
}

describe("CanViewDraft", () => {
  test("lets a viewer granted on the space view its draft", async () => {
    const { view } = setup([
      { scope: "space", email: viewer, space: space.slug },
    ]);

    expect(await view.execute({ viewer, draft: draft.id })).toBe(true);
  });

  test("denies a viewer without a grant", async () => {
    const { view } = setup();

    expect(await view.execute({ viewer, draft: draft.id })).toBe(false);
  });

  test("denies a missing draft, even to a space owner", async () => {
    const { view } = setup();

    expect(
      await view.execute({ viewer: owner, draft: "missing" as DraftId }),
    ).toBe(false);
  });

  test("denies a draft whose space is missing, even to a granted viewer", async () => {
    const { view } = setup([
      { scope: "draft", email: viewer, draft: orphanDraft.id },
    ]);

    expect(await view.execute({ viewer, draft: orphanDraft.id })).toBe(false);
  });
});
