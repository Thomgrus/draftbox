import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type {
  CloseSession,
  CreatePrototype,
  CreateSpace,
  GrantAccess,
  ListMySpaces,
  ListSpacePrototypes,
  PrepareVersion,
  PublishVersion,
  ResolveSession,
  RevokeAccess,
} from "../../application/ports/driving.ts";
import type { Upload } from "../../application/ports/upload.ts";
import type { AccessTarget } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import { type Prototype, parsePrototypeId } from "../../domain/prototype.ts";
import type { Result } from "../../domain/result.ts";
import { parseSpaceSlug, type Space } from "../../domain/space.ts";
import type { PrototypeVersion, VersionFile } from "../../domain/version.ts";
import { applicationHeaders } from "./secure-headers.ts";
import {
  NO_SESSION_COOKIE,
  presentedToken,
  signedIn,
} from "./session-cookie.ts";

type UseCases = {
  readonly createSpace: CreateSpace;
  readonly listMySpaces: ListMySpaces;
  readonly createPrototype: CreatePrototype;
  readonly listSpacePrototypes: ListSpacePrototypes;
  readonly grantAccess: GrantAccess;
  readonly revokeAccess: RevokeAccess;
  readonly prepareVersion: PrepareVersion;
  readonly publishVersion: PublishVersion;
};

type ErrorOf<Port> = Port extends {
  execute(input: never): Promise<Result<unknown, infer E>>;
}
  ? E
  : never;

type UseCaseError = ErrorOf<UseCases[keyof UseCases]>;

const STATUS = {
  "creator-not-allowed": 403,
  "space-not-found": 404,
  "prototype-not-found": 404,
  "too-many-spaces": 409,
  "too-many-prototypes": 409,
  "too-many-grants": 409,
  "files-missing": 409,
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
  // A generated id that was already taken: asking again draws another.
  "slug-taken": 503,
  "prototype-id-taken": 503,
} as const satisfies Record<UseCaseError, number>;

// What the adapter refuses by itself, before any use case.
type RequestError =
  | "invalid-request"
  | "invalid-email"
  | "unauthenticated"
  | "cross-origin"
  | "not-found"
  | "request-too-large"
  | "internal-error";

// The longest manifest a version may have: each character of a path takes
// three bytes at most, and the rest of a file's entry is well under 256.
const MAX_BODY_SIZE =
  LIMITS.filesPerVersion * (3 * LIMITS.prototypeFilePathLength + 256);

const SAFE_METHODS = new Set(["GET", "HEAD"]);

const HEADERS = { "cache-control": "no-store" };

function answer(status: number, body: unknown, type = "application/json") {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, "content-type": type },
  });
}

function done() {
  return new Response(null, { status: 204, headers: HEADERS });
}

// In the format of RFC 9457, where code is a member of our own.
function problem(status: number, code: UseCaseError | RequestError) {
  return answer(status, { status, code }, "application/problem+json");
}

function failure(error: UseCaseError) {
  return problem(STATUS[error], error);
}

function spaceBody(space: Space) {
  return {
    slug: space.slug,
    name: space.name,
    createdAt: space.createdAt.toISOString(),
  };
}

function prototypeBody(prototype: Prototype) {
  return {
    id: prototype.id,
    space: prototype.spaceId,
    label: prototype.label,
    createdAt: prototype.createdAt.toISOString(),
  };
}

function contentBody({ hash, size }: VersionFile) {
  return { hash, size };
}

function uploadBody({ content, target }: Upload) {
  const { url, method, headers } = target;
  return { ...contentBody(content), upload: { url, method, headers } };
}

function versionBody(version: PrototypeVersion) {
  return {
    prototype: version.prototypeId,
    number: version.number,
    createdAt: version.createdAt.toISOString(),
    files: [...version.files].map(([path, file]) => ({
      path,
      ...contentBody(file),
    })),
  };
}

const SpaceInput = z.object({ name: z.string() });
const PrototypeInput = z.object({ label: z.string() });
const VersionInput = z.object({
  files: z.array(
    z.object({ path: z.string(), hash: z.string(), size: z.number() }),
  ),
});

// The JSON API of the application, as a function from a request to its
// response. It is meant to be the only thing on its origin: it trusts a
// request that names that origin, unless the browser says it comes from
// elsewhere.
export function httpApi(
  deps: UseCases & {
    readonly resolveSession: ResolveSession;
    readonly closeSession: CloseSession;
    readonly origin: string;
    // Told each error that a request ends on without an answer of its own.
    readonly report: (error: unknown) => void;
  },
): (request: Request) => Promise<Response> {
  const app = new Hono<{ Variables: { actor: Email } }>().basePath("/api");

  app.onError((error) => {
    deps.report(error);
    return problem(500, "internal-error");
  });
  app.notFound(() => problem(404, "not-found"));

  // A page of another origin can make the browser ask with the session.
  // These keep it from loading the answer, as a script or otherwise.
  app.use(applicationHeaders());
  app.use(async (c, next) => {
    // A page of another origin, a prototype for one, can make the browser
    // send a request along with the session. It cannot choose these headers:
    // the origin a request names, and where a browser says it comes from.
    // Hono's own check is not used: it lets a JSON body through and is
    // content with either header.
    const from = c.req.header("sec-fetch-site");
    const same =
      c.req.header("origin") === deps.origin &&
      (from === undefined || from === "same-origin");
    if (!SAFE_METHODS.has(c.req.method) && !same) {
      return problem(403, "cross-origin");
    }
    return next();
  });

  // Signing out does not require a session that still stands: a browser
  // whose session is over is told to forget it all the same.
  app.delete("/session", async (c) => {
    const token = presentedToken(c.req.raw);
    if (token !== undefined) await deps.closeSession.execute({ token });
    return new Response(null, {
      status: 204,
      headers: {
        ...HEADERS,
        "set-cookie": NO_SESSION_COOKIE,
        // What this host's pages kept in the browser is not for who uses it
        // next. Not "cookies": that would reach every host of the domain
        // this one is registered under.
        "clear-site-data": '"cache", "storage"',
      },
    });
  });

  app.use(async (c, next) => {
    const actor = await signedIn(c.req.raw, deps.resolveSession);
    if (actor === undefined) return problem(401, "unauthenticated");
    c.set("actor", actor);
    return next();
  });
  app.use(
    bodyLimit({
      maxSize: MAX_BODY_SIZE,
      onError: () => problem(413, "request-too-large"),
    }),
  );

  async function input<Schema extends z.ZodType>(
    request: { json(): Promise<unknown> },
    schema: Schema,
  ): Promise<z.infer<Schema> | undefined> {
    const body = await request.json().catch(() => undefined);
    const parsed = schema.safeParse(body);
    return parsed.success ? parsed.data : undefined;
  }

  app.get("/session", (c) => answer(200, { email: c.var.actor }));

  app.post("/spaces", async (c) => {
    const body = await input(c.req, SpaceInput);
    if (body === undefined) return problem(400, "invalid-request");
    const created = await deps.createSpace.execute({
      actor: c.var.actor,
      name: body.name,
    });
    return created.ok
      ? answer(201, spaceBody(created.value))
      : failure(created.error);
  });

  app.get("/spaces", async (c) => {
    const spaces = await deps.listMySpaces.execute({ actor: c.var.actor });
    return answer(200, { spaces: spaces.map(spaceBody) });
  });

  app.post("/spaces/:slug/prototypes", async (c) => {
    const space = parseSpaceSlug(c.req.param("slug"));
    if (!space.ok) return failure("space-not-found");
    const body = await input(c.req, PrototypeInput);
    if (body === undefined) return problem(400, "invalid-request");
    const created = await deps.createPrototype.execute({
      actor: c.var.actor,
      space: space.value,
      label: body.label,
    });
    return created.ok
      ? answer(201, prototypeBody(created.value))
      : failure(created.error);
  });

  app.get("/spaces/:slug/prototypes", async (c) => {
    const space = parseSpaceSlug(c.req.param("slug"));
    if (!space.ok) return failure("space-not-found");
    const listed = await deps.listSpacePrototypes.execute({
      actor: c.var.actor,
      space: space.value,
    });
    return listed.ok
      ? answer(200, { prototypes: listed.value.map(prototypeBody) })
      : failure(listed.error);
  });

  async function changeAccess(
    useCase: GrantAccess | RevokeAccess,
    actor: Email,
    path: { readonly slug: string; readonly email: string },
    target: AccessTarget | undefined,
  ) {
    const space = parseSpaceSlug(path.slug);
    if (!space.ok || target === undefined) return failure("space-not-found");
    const email = parseEmail(path.email);
    if (!email.ok) return problem(422, email.error);
    const changed = await useCase.execute({
      actor,
      space: space.value,
      email: email.value,
      target,
    });
    return changed.ok ? done() : failure(changed.error);
  }

  function prototypeTarget(id: string): AccessTarget | undefined {
    const prototypeId = parsePrototypeId(id);
    return prototypeId.ok
      ? { scope: "prototype", prototypeId: prototypeId.value }
      : undefined;
  }

  const WHOLE_SPACE: AccessTarget = { scope: "space" };
  const SPACE_VIEWER = "/spaces/:slug/viewers/:email";
  const PROTOTYPE_VIEWER = "/spaces/:slug/prototypes/:id/viewers/:email";

  app.put(SPACE_VIEWER, (c) =>
    changeAccess(deps.grantAccess, c.var.actor, c.req.param(), WHOLE_SPACE),
  );
  app.delete(SPACE_VIEWER, (c) =>
    changeAccess(deps.revokeAccess, c.var.actor, c.req.param(), WHOLE_SPACE),
  );
  app.put(PROTOTYPE_VIEWER, (c) =>
    changeAccess(
      deps.grantAccess,
      c.var.actor,
      c.req.param(),
      prototypeTarget(c.req.param("id")),
    ),
  );
  app.delete(PROTOTYPE_VIEWER, (c) =>
    changeAccess(
      deps.revokeAccess,
      c.var.actor,
      c.req.param(),
      prototypeTarget(c.req.param("id")),
    ),
  );

  app.post("/prototypes/:id/versions/prepare", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    const body = await input(c.req, VersionInput);
    if (body === undefined) return problem(400, "invalid-request");
    const prepared = await deps.prepareVersion.execute({
      actor: c.var.actor,
      prototypeId: prototypeId.value,
      files: body.files,
    });
    return prepared.ok
      ? answer(200, {
          missing: prepared.value.map(uploadBody),
        })
      : failure(prepared.error);
  });

  app.post("/prototypes/:id/versions", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    const body = await input(c.req, VersionInput);
    if (body === undefined) return problem(400, "invalid-request");
    const published = await deps.publishVersion.execute({
      actor: c.var.actor,
      prototypeId: prototypeId.value,
      files: body.files,
    });
    return published.ok
      ? answer(200, versionBody(published.value))
      : failure(published.error);
  });

  return async (request) => app.fetch(request);
}
