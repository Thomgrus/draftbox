import { Hono } from "hono";
import type {
  CloseSession,
  GrantAccess,
  MakePrivate,
  MakePublic,
  ResolveSession,
  RevokeAccess,
} from "../../application/ports/driving.ts";
import type { AccessTarget } from "../../domain/access.ts";
import { type Email, parseEmail } from "../../domain/email.ts";
import {
  isPublic,
  type Prototype,
  parsePrototypeId,
} from "../../domain/prototype.ts";
import { parseSpaceSlug, type Space } from "../../domain/space.ts";
import { prototypeTarget, WHOLE_SPACE } from "./access-targets.ts";
import { jsonInput, PrototypeInput, SpaceInput } from "./inputs.ts";
import { answer, done, failure, problem } from "./json-answers.ts";
import { type Routed, telling } from "./routed.ts";
import { mayChange } from "./same-origin.ts";
import { applicationHeaders } from "./secure-headers.ts";
import { signedIn, signOut } from "./session-cookie.ts";
import { STATUS, type UseCases } from "./statuses.ts";
import { manifestLimit, versionCalls } from "./versions.ts";

function spaceBody(space: Space) {
  return {
    slug: space.slug,
    name: space.name,
    createdAt: space.createdAt.toISOString(),
  };
}

// The JSON API of the application, as a function from a request to its
// response. It is meant to be the only thing on its origin: it trusts a
// request that names that origin, unless the browser says it comes from
// elsewhere.
export function httpApi(
  deps: UseCases & {
    readonly resolveSession: ResolveSession;
    readonly closeSession: CloseSession;
    readonly origin: string;
    // Whether a prototype may be public here.
    readonly publicLinks: boolean;
    // Told each error that a request ends on without an answer of its own.
    readonly report: (error: unknown) => void;
    readonly routed?: Routed | undefined;
  },
): (request: Request) => Promise<Response> {
  const app = new Hono<{ Variables: { actor: Email } }>().basePath("/api");
  const versions = versionCalls(deps);
  const prototypeBody = (prototype: Prototype) => ({
    id: prototype.id,
    space: prototype.spaceId,
    label: prototype.label,
    createdAt: prototype.createdAt.toISOString(),
    public: isPublic(prototype, deps.publicLinks),
  });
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
    return done(forget);
  });

  app.use(async (c, next) => {
    const actor = await signedIn(c.req.raw, deps.resolveSession);
    if (actor === undefined) return problem(401, "unauthenticated");
    c.set("actor", actor);
    return next();
  });
  app.use(manifestLimit());

  app.get("/session", (c) => answer(200, { email: c.var.actor }));

  app.post("/spaces", async (c) => {
    const body = await jsonInput(c.req, SpaceInput);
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
    const body = await jsonInput(c.req, PrototypeInput);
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

  async function changeOpening(
    useCase: MakePublic | MakePrivate,
    actor: Email,
    id: string,
  ) {
    const prototypeId = parsePrototypeId(id);
    if (!prototypeId.ok) return failure("prototype-not-found");
    const changed = await useCase.execute({
      actor,
      prototypeId: prototypeId.value,
    });
    return changed.ok ? done() : failure(changed.error);
  }

  const PROTOTYPE_PUBLIC = "/prototypes/:id/public";

  app.put(PROTOTYPE_PUBLIC, (c) =>
    changeOpening(deps.makePublic, c.var.actor, c.req.param("id")),
  );
  app.delete(PROTOTYPE_PUBLIC, (c) =>
    changeOpening(deps.makePrivate, c.var.actor, c.req.param("id")),
  );

  app.post("/prototypes/:id/versions/prepare", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    return versions.prepare(c.req, {
      actor: c.var.actor,
      prototypeId: prototypeId.value,
    });
  });

  app.post("/prototypes/:id/versions", async (c) => {
    const prototypeId = parsePrototypeId(c.req.param("id"));
    if (!prototypeId.ok) return failure("prototype-not-found");
    return versions.publish(c.req, {
      actor: c.var.actor,
      prototypeId: prototypeId.value,
    });
  });

  return async (request) => app.fetch(request);
}
