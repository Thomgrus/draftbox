import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type {
  CloseSession,
  GrantAccess,
  ResolveSession,
  RevokeAccess,
} from "../../application/ports/driving.ts";
import type { Upload } from "../../application/ports/upload.ts";
import type { ReadCodes } from "../../browser/contract.ts";
import type { AccessTarget } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import { LIMITS } from "../../domain/limits.ts";
import { type Prototype, parsePrototypeId } from "../../domain/prototype.ts";
import { parseSpaceSlug, type Space } from "../../domain/space.ts";
import type { PrototypeVersion, VersionFile } from "../../domain/version.ts";
import { prototypeTarget, WHOLE_SPACE } from "./access-targets.ts";
import { PrototypeInput, SpaceInput } from "./inputs.ts";
import { type Routed, telling } from "./routed.ts";
import { mayChange } from "./same-origin.ts";
import { applicationHeaders } from "./secure-headers.ts";
import { signedIn, signOut } from "./session-cookie.ts";
import {
  type ErrorOf,
  STATUS,
  type UseCaseError,
  type UseCases,
} from "./statuses.ts";

// What the adapter answers a call about versions with by itself, before
// its use case is asked anything: nothing is stored.
type VersionRequestError =
  | "invalid-request"
  | "unauthenticated"
  | "cross-origin"
  | "not-found"
  | "request-too-large";

// What the adapter answers with by itself. internal-error may come once
// a use case has stored something.
type RequestError = VersionRequestError | "invalid-email" | "internal-error";

// The longest manifest a version may have: each character of a path takes
// three bytes at most, and the rest of a file's entry is well under 256.
const MAX_BODY_SIZE =
  LIMITS.filesPerVersion * (3 * LIMITS.prototypeFilePathLength + 256);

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

// The codes that the script of the page of a prototype reads of the two
// calls it makes: one that a call cannot answer with before it stores
// anything fails to compile.
type Read<
  Codes extends {
    readonly prepare: ErrorOf<UseCases["prepareVersion"]> | VersionRequestError;
    readonly publish: ErrorOf<UseCases["publishVersion"]> | VersionRequestError;
  },
> = Codes[keyof Codes];

type Code = UseCaseError | RequestError | Read<ReadCodes>;

// In the format of RFC 9457, where code is a member of our own.
function problem(status: number, code: Code) {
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
    readonly routed?: Routed | undefined;
  },
): (request: Request) => Promise<Response> {
  const app = new Hono<{ Variables: { actor: Email } }>().basePath("/api");
  app.use(telling(deps.routed));

  app.onError((error) => {
    deps.report(error);
    return problem(500, "internal-error");
  });
  app.notFound(() => problem(404, "not-found"));

  // A page of another origin can make the browser ask with the session.
  // These keep it from loading the answer, as a script or otherwise.
  app.use(applicationHeaders());
  app.use(async (c, next) => {
    if (!mayChange(c.req.raw, deps.origin)) {
      return problem(403, "cross-origin");
    }
    return next();
  });

  app.delete("/session", async (c) => {
    const forget = await signOut(c.req.raw, deps.closeSession);
    return new Response(null, {
      status: 204,
      headers: { ...HEADERS, ...forget },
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

  app.delete("/spaces/:slug", async (c) => {
    const space = parseSpaceSlug(c.req.param("slug"));
    if (!space.ok) return failure("space-not-found");
    const deleted = await deps.deleteSpace.execute({
      actor: c.var.actor,
      space: space.value,
    });
    return deleted.ok ? done() : failure(deleted.error);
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
    const viewed = await deps.viewSpace.execute({
      actor: c.var.actor,
      space: space.value,
    });
    return viewed.ok
      ? answer(200, { prototypes: viewed.value.prototypes.map(prototypeBody) })
      : failure(viewed.error);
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
    if (!email.ok) return problem(STATUS[email.error], email.error);
    const changed = await useCase.execute({
      actor,
      space: space.value,
      email: email.value,
      target,
    });
    return changed.ok ? done() : failure(changed.error);
  }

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

  app.get("/prototypes/:id", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    const viewed = await deps.viewPrototype.execute({
      actor: c.var.actor,
      prototypeId: prototypeId.value,
    });
    if (!viewed.ok) return failure(viewed.error);
    const { prototype, viewers, versions } = viewed.value;
    return answer(200, {
      ...prototypeBody(prototype),
      viewers,
      versions: versions.map(({ number, createdAt, files, size }) => ({
        number,
        createdAt: createdAt.toISOString(),
        files,
        size,
      })),
    });
  });

  app.delete("/prototypes/:id", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    const deleted = await deps.deletePrototype.execute({
      actor: c.var.actor,
      prototypeId: prototypeId.value,
    });
    return deleted.ok ? done() : failure(deleted.error);
  });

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
