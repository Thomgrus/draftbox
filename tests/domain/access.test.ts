import { describe, expect, test } from "vitest";
import {
  type AccessGrant,
  canViewDraft,
  isSpaceOwner,
  ownedSpaces,
} from "../../src/domain/access.ts";
import type { Draft, DraftId } from "../../src/domain/draft.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
} from "../../src/domain/space.ts";

function email(input: string): Email {
  const result = parseEmail(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function spaceSlug(input: string) {
  const result = parseSpaceSlug(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

function spaceName(input: string) {
  const result = parseSpaceName(input);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const owner = email("owner@example.com");
const viewer = email("viewer@example.com");
const space: Space = {
  slug: spaceSlug("k3x9q2m7a1b4"),
  name: spaceName("Landing pages"),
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

describe("canViewDraft", () => {
  test("lets the space owner view without any grant", () => {
    expect(canViewDraft(space, draft, owner, [])).toBe(true);
  });

  test("denies an email without a grant", () => {
    expect(canViewDraft(space, draft, viewer, [])).toBe(false);
  });

  test.each<[string, AccessGrant]>([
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
        space: spaceSlug("a1b2c3d4e5f6"),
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
        email: email("other@example.com"),
        draft: draft.id,
        role: "viewer",
      },
    ],
  ])("denies an email granted only on %s", (_, grant) => {
    expect(canViewDraft(space, draft, viewer, [grant])).toBe(false);
  });

  test("denies even the owner with a draft grant when the draft belongs to another space", () => {
    const foreignDraft: Draft = {
      ...draft,
      spaceId: spaceSlug("a1b2c3d4e5f6"),
    };
    const grant: AccessGrant = {
      scope: "draft",
      email: owner,
      draft: draft.id,
      role: "viewer",
    };
    expect(canViewDraft(space, foreignDraft, owner, [grant])).toBe(false);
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
    expect(isSpaceOwner(spaceSlug("a1b2c3d4e5f6"), owner, grants)).toBe(false);
  });
});
