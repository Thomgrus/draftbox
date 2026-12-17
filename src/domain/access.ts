import type { Draft, DraftId } from "./draft.ts";
import type { Email } from "./email.ts";
import type { Space, SpaceSlug } from "./space.ts";

export type AccessGrant =
  | {
      readonly scope: "space";
      readonly email: Email;
      readonly space: SpaceSlug;
    }
  | { readonly scope: "draft"; readonly email: Email; readonly draft: DraftId };

export function canViewDraft(
  space: Space,
  draft: Draft,
  viewer: Email,
  grants: readonly AccessGrant[],
): boolean {
  if (draft.spaceId !== space.slug) return false;
  return (
    viewer === space.owner ||
    grants.some(
      (grant) =>
        grant.email === viewer &&
        (grant.scope === "space"
          ? grant.space === space.slug
          : grant.draft === draft.id),
    )
  );
}
