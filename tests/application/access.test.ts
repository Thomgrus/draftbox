import { describe, expect, test } from "vitest";
import { spaceOwnerAuthorizer } from "../../src/application/authorize-space-owner.ts";
import { canViewDraft } from "../../src/application/can-view-draft.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import type { OwnerGrant, ViewerGrant } from "../../src/domain/access.ts";
import type { Draft, DraftId } from "../../src/domain/draft.ts";
import { parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const viewer = unwrap(parseEmail("viewer@example.com"));
const space: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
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
const ownerGrant: OwnerGrant = {
  email: owner,
  scope: "space",
  space: space.slug,
  role: "owner",
};
const orphanDraft: Draft = {
  ...draft,
  id: "draft-orphan" as DraftId,
  spaceId: unwrap(parseSpaceSlug("zzzzzzzzzzzz")),
};

const spaceGrant: ViewerGrant = {
  email: viewer,
  scope: "space",
  space: space.slug,
  role: "viewer",
};
const draftGrant: ViewerGrant = {
  email: viewer,
  scope: "draft",
  draft: draft.id,
  role: "viewer",
};

function setup(initialGrants: ViewerGrant[] = []) {
  const store = inMemoryStore({
    spaces: [space],
    drafts: [draft, orphanDraft],
    grants: [ownerGrant, ...initialGrants],
  });
  const authorizer = spaceOwnerAuthorizer(store);
  const view = canViewDraft(store);
  return {
    grant: grantAccess({ authorizer, access: store.access }),
    revoke: revokeAccess({ authorizer, access: store.access }),
    list: listMySpaces(store),
    view,
    viewerCanView: () => view.execute({ viewer, draft: draft.id }),
  };
}

describe("CanViewDraft", () => {
  test("lets a viewer granted on the space view its draft", async () => {
    const { view } = setup([spaceGrant]);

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
    const { view } = setup([{ ...draftGrant, draft: orphanDraft.id }]);

    expect(await view.execute({ viewer, draft: orphanDraft.id })).toBe(false);
  });
});

describe.each([
  ["GrantAccess", "grant"],
  ["RevokeAccess", "revoke"],
] as const)("%s", (_, useCase) => {
  test("refuses a space that does not exist", async () => {
    const result = await setup()[useCase].execute({
      actor: owner,
      grant: { ...spaceGrant, space: unwrap(parseSpaceSlug("zzzzzzzzzzzz")) },
    });

    expect(result).toEqual({ ok: false, error: "space-not-found" });
  });

  test("refuses a draft-scoped grant on a draft that does not exist, as a missing space", async () => {
    const result = await setup()[useCase].execute({
      actor: owner,
      grant: { ...draftGrant, draft: "missing" as DraftId },
    });

    expect(result).toEqual({ ok: false, error: "space-not-found" });
  });

  test.each([
    ["the space", spaceGrant],
    ["a draft of the space", draftGrant],
  ])(
    "refuses an actor who does not own %s, as a missing space",
    async (_, grant) => {
      const result = await setup()[useCase].execute({ actor: viewer, grant });

      expect(result).toEqual({ ok: false, error: "space-not-found" });
    },
  );
});

describe("GrantAccess", () => {
  test.each([
    ["the whole space", spaceGrant],
    ["one draft", draftGrant],
  ])("lets the owner grant access to %s", async (_, grant) => {
    const { grant: useCase, viewerCanView } = setup();

    const result = await useCase.execute({ actor: owner, grant });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await viewerCanView()).toBe(true);
  });

  test("grants nothing when refused", async () => {
    const { grant, viewerCanView } = setup();

    await grant.execute({ actor: viewer, grant: spaceGrant });

    expect(await viewerCanView()).toBe(false);
  });
});

describe("RevokeAccess", () => {
  test("lets the owner revoke a grant", async () => {
    const { revoke, viewerCanView } = setup([draftGrant]);

    const result = await revoke.execute({ actor: owner, grant: draftGrant });

    expect(result).toEqual({ ok: true, value: undefined });
    expect(await viewerCanView()).toBe(false);
  });

  test("succeeds on a grant that was never given", async () => {
    const { revoke } = setup();

    const result = await revoke.execute({ actor: owner, grant: spaceGrant });

    expect(result).toEqual({ ok: true, value: undefined });
  });

  test("leaves the owner owning the space after revoking their own viewer grant", async () => {
    const { grant, revoke, view, list } = setup();
    const ownViewerGrant: ViewerGrant = { ...spaceGrant, email: owner };
    await grant.execute({ actor: owner, grant: ownViewerGrant });

    await revoke.execute({ actor: owner, grant: ownViewerGrant });

    expect(await view.execute({ viewer: owner, draft: draft.id })).toBe(true);
    expect(await list.execute({ actor: owner })).toEqual([space]);
    expect(await grant.execute({ actor: owner, grant: spaceGrant })).toEqual({
      ok: true,
      value: undefined,
    });
  });

  test("revokes nothing when refused", async () => {
    const { revoke, viewerCanView } = setup([spaceGrant]);

    await revoke.execute({ actor: viewer, grant: spaceGrant });

    expect(await viewerCanView()).toBe(true);
  });
});
