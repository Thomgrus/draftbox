import type { Draft, DraftId } from "./draft.ts";
import type { Email } from "./email.ts";
import type { SpaceSlug } from "./space.ts";

export type AccessGrant =
  | {
      readonly scope: "space";
      readonly email: Email;
      readonly space: SpaceSlug;
    }
  | { readonly scope: "draft"; readonly email: Email; readonly draft: DraftId };

export function canViewDraft(
  viewer: Email,
  draft: Draft,
  grants: readonly AccessGrant[],
): boolean {
  return (
    viewer === draft.space.owner ||
    grants.some(
      (grant) =>
        grant.email === viewer &&
        (grant.scope === "space"
          ? grant.space === draft.space.slug
          : grant.draft === draft.id),
    )
  );
}
