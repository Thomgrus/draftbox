import { describe, expect, test } from "vitest";
import { type AccessGrant, canViewDraft } from "../../src/domain/access.ts";
import type { Draft, DraftId } from "../../src/domain/draft.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import { parseSpaceSlug, type Space } from "../../src/domain/space.ts";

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

const owner = email("owner@example.com");
const viewer = email("viewer@example.com");
const space: Space = {
  slug: spaceSlug("k3x9q2m7a1b4"),
  name: "Landing pages",
  owner,
  createdAt: new Date("2026-01-01T00:00:00Z"),
};
const draft: Draft = {
  id: "draft-1" as DraftId,
  space: space.slug,
  label: "Hero v2",
  source: "upload",
  files: [],
  createdAt: new Date("2026-01-02T00:00:00Z"),
};

describe("canViewDraft", () => {
  test("lets the space owner view without any grant", () => {
    expect(canViewDraft(owner, draft, space, [])).toBe(true);
  });

  test("denies an email without a grant", () => {
    expect(canViewDraft(viewer, draft, space, [])).toBe(false);
  });

  test.each<[string, AccessGrant]>([
    ["the whole space", { scope: "space", email: viewer, space: space.slug }],
    ["this draft", { scope: "draft", email: viewer, draft: draft.id }],
  ])("allows an email granted on %s", (_, grant) => {
    expect(canViewDraft(viewer, draft, space, [grant])).toBe(true);
  });

  test.each<[string, AccessGrant]>([
    [
      "another space",
      { scope: "space", email: viewer, space: spaceSlug("a1b2c3d4e5f6") },
    ],
    [
      "another draft",
      { scope: "draft", email: viewer, draft: "draft-2" as DraftId },
    ],
    [
      "this draft but for another email",
      { scope: "draft", email: email("other@example.com"), draft: draft.id },
    ],
  ])("denies an email granted only on %s", (_, grant) => {
    expect(canViewDraft(viewer, draft, space, [grant])).toBe(false);
  });
});
