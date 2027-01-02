import type {
  CreatePrototype,
  CreateSpace,
  DeletePrototype,
  DeleteSpace,
  GrantAccess,
  ListMySpaces,
  MakePrivate,
  MakePublic,
  PrepareVersion,
  PublishVersion,
  RevokeAccess,
  ViewPrototype,
  ViewSpace,
} from "../../application/ports/driving.ts";
import type { Result } from "../../domain/result.ts";

// The use cases whose refusals are answered over HTTP.
export type UseCases = {
  readonly createSpace: CreateSpace;
  readonly deleteSpace: DeleteSpace;
  readonly listMySpaces: ListMySpaces;
  readonly createPrototype: CreatePrototype;
  readonly deletePrototype: DeletePrototype;
  readonly makePublic: MakePublic;
  readonly makePrivate: MakePrivate;
  readonly viewSpace: ViewSpace;
  readonly viewPrototype: ViewPrototype;
  readonly grantAccess: GrantAccess;
  readonly revokeAccess: RevokeAccess;
  readonly prepareVersion: PrepareVersion;
  readonly publishVersion: PublishVersion;
};

export type ErrorOf<Port> = Port extends {
  execute(input: never): Promise<Result<unknown, infer E>>;
}
  ? E
  : never;

export type UseCaseError = ErrorOf<UseCases[keyof UseCases]>;

// The status an answer has when a use case refuses with each of its errors,
// or when an address it was to be given is no e-mail address,
// whether the answer is JSON or a page.
export const STATUS = {
  "creator-not-allowed": 403,
  "public-links-off": 403,
  "space-not-found": 404,
  "prototype-not-found": 404,
  "too-many-spaces": 409,
  "too-many-prototypes": 409,
  "too-many-grants": 409,
  "files-missing": 409,
  "invalid-email": 422,
  "invalid-space-name": 422,
  "invalid-prototype-label": 422,
  "invalid-prototype-file-path": 422,
  "invalid-content-hash": 422,
  "invalid-file-size": 422,
  "duplicate-file-path": 422,
  "missing-entry-page": 422,
  "too-many-files": 422,
  "file-too-large": 422,
  "version-too-large": 422,
  // A content that is being removed: asking again finds it gone.
  "removal-under-way": 503,
  // A generated id that was already taken: asking again draws another.
  "slug-taken": 503,
  "prototype-id-taken": 503,
} as const satisfies Record<UseCaseError | "invalid-email", number>;
