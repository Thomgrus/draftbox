import { describe, expect, test } from "vitest";
import {
  type AccessGrant,
  canViewDraft,
  isSpaceOwner,
  ownedSpaces,
} from "../../src/domain/access.ts";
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

describe("canViewDraft", () => {
  test("denies an email without a grant", () => {
    expect(canViewDraft(space, draft, viewer, [])).toBe(false);
  });

  test.each<[string, AccessGrant]>([
    [
      "the whole space as its owner",
      { scope: "space", email: viewer, space: space.slug, role: "owner" },
    ],
    [
      "the whole space",
      { scope: "space", email: viewer, space: space.slug, role: "viewer" },
    ],
    [
      "this draft",
      { scope: "draft", email: viewer, draft: draft.id, role: "viewer" },
    ],
  ])("allows an email granted on %s", (_, grant) => {
    expect(canViewDraft(space, draft, viewer, [grant])).toBe(true);
  });

  test.each<[string, AccessGrant]>([
    [
      "another space",
      {
        scope: "space",
        email: viewer,
        space: unwrap(parseSpaceSlug("a1b2c3d4e5f6")),
        role: "viewer",
      },
    ],
    [
      "another draft",
      {
        scope: "draft",
        email: viewer,
        draft: "draft-2" as DraftId,
        role: "viewer",
      },
    ],
    [
      "this draft but for another email",
      {
        scope: "draft",
        email: unwrap(parseEmail("other@example.com")),
        draft: draft.id,
        role: "viewer",
      },
    ],
  ])("denies an email granted only on %s", (_, grant) => {
    expect(canViewDraft(space, draft, viewer, [grant])).toBe(false);
  });

  test("denies a draft grant when the draft belongs to another space", () => {
    const foreignDraft: Draft = {
      ...draft,
      spaceId: unwrap(parseSpaceSlug("a1b2c3d4e5f6")),
    };
    const grant: AccessGrant = {
      scope: "draft",
      email: viewer,
      draft: draft.id,
      role: "viewer",
    };
    expect(canViewDraft(space, foreignDraft, viewer, [grant])).toBe(false);
  });
});

describe("ownedSpaces", () => {
  test("lists the spaces an email holds an owner grant on", () => {
    const grant: AccessGrant = {
      email: owner,
      scope: "space",
      space: space.slug,
      role: "owner",
    };

    expect(ownedSpaces(owner, [grant])).toEqual([space.slug]);
  });

  test.each<[string, AccessGrant]>([
    [
      "a viewer grant on the space",
      { email: owner, scope: "space", space: space.slug, role: "viewer" },
    ],
    [
      "another email's owner grant",
      { email: viewer, scope: "space", space: space.slug, role: "owner" },
    ],
  ])("does not count %s", (_, grant) => {
    expect(ownedSpaces(owner, [grant])).toEqual([]);
  });
});

describe("isSpaceOwner", () => {
  const grants: AccessGrant[] = [
    { email: owner, scope: "space", space: space.slug, role: "owner" },
  ];

  test("holds on a space the email has an owner grant on", () => {
    expect(isSpaceOwner(space.slug, owner, grants)).toBe(true);
  });

  test("does not hold on another space", () => {
    expect(
      isSpaceOwner(unwrap(parseSpaceSlug("a1b2c3d4e5f6")), owner, grants),
    ).toBe(false);
  });
});
