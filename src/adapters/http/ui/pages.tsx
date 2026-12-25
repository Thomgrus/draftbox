import { createHash } from "node:crypto";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { type LanguageVariables, languageDetector } from "hono/language";
import { getMimeType } from "hono/utils/mime";
import { z } from "zod";
import type {
  CanCreateSpace,
  CloseSession,
  CreatePrototype,
  CreateSpace,
  ListMySpaces,
  ListSpacesSharedWithMe,
  ResolveSession,
  ViewSpace,
} from "../../../application/ports/driving.ts";
import type { Email } from "../../../domain/email.ts";
import type { PrototypeId } from "../../../domain/prototype.ts";
import { parseSpaceSlug, type SpaceSlug } from "../../../domain/space.ts";
import { PrototypeInput, SpaceInput } from "../inputs.ts";
import { originAt } from "../pass-addresses.ts";
import { mayChange } from "../same-origin.ts";
import { pageHeaders } from "../secure-headers.ts";
import { signedIn, signOut } from "../session-cookie.ts";
import { STATUS } from "../statuses.ts";
import {
  failedDetail,
  failedTitle,
  type Message,
  mayNotCreate,
  notFoundDetail,
  notFoundTitle,
  refusedDetail,
  refusedTitle,
} from "./messages.ts";
import {
  LANGUAGE_COOKIE,
  LANGUAGES,
  LOOKS,
  languageCookie,
  languageOf,
  THEME_COOKIE,
  themeCookie,
  themeOf,
} from "./preferences.ts";
import {
  ASSET,
  HOME,
  PREFERENCES,
  SIGN_OUT,
  SPACE,
  SPACE_PROTOTYPES,
  SPACES,
  signInFor,
  spacePath,
} from "./routes.ts";
import { Home } from "./views/home.tsx";
import type { Frame } from "./views/layout.tsx";
import type { Refused } from "./views/parts.tsx";
import { Problem } from "./views/problem.tsx";
import { type PrototypeRefusal, SpacePage } from "./views/space.tsx";
import { type SpaceRefusal, Spaces } from "./views/spaces.tsx";

// The files the pages load, each under its name.
export type Assets = ReadonlyMap<string, Uint8Array<ArrayBuffer>>;

// The longest form a page sends: a few short fields.
const MAX_FORM_SIZE = 16 * 1024;

// A browser keeps a file for a year without asking again: its address
// changes when any file does.
const FOR_GOOD = "public, max-age=31536000, immutable";

// One button of the preferences was pressed: it alone is sent, with where
// to come back to.
const PreferencesInput = z.object({
  language: z.enum(LANGUAGES).optional(),
  theme: z.enum(LOOKS).optional(),
  return: z.string(),
});

// What tells one set of files from another: a few characters that change
// when a name or a byte does. Each file is told by its name and what its
// bytes hash to, and the files are told in the order of their characters,
// which is the same on every machine.
function versionOf(assets: Assets): string {
  const files = [...assets].map(([name, bytes]) =>
    JSON.stringify([name, createHash("sha256").update(bytes).digest().toHex()]),
  );
  const told = files.toSorted().join();
  return createHash("sha256").update(told).digest("hex").slice(0, 16);
}

type Env = { Variables: LanguageVariables };

// The pages of the application, as a function from a request to its
// response. Fails when a file of assets is of a kind it has no name for.
export function pages(deps: {
  readonly resolveSession: ResolveSession;
  readonly closeSession: CloseSession;
  readonly canCreateSpace: CanCreateSpace;
  readonly createSpace: CreateSpace;
  readonly listMySpaces: ListMySpaces;
  readonly listSpacesSharedWithMe: ListSpacesSharedWithMe;
  readonly viewSpace: ViewSpace;
  readonly createPrototype: CreatePrototype;
  // The domain each prototype has its site at a subdomain of.
  readonly prototypesDomain: string;
  readonly origin: string;
  readonly assets: Assets;
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
}): (request: Request) => Promise<Response> {
  const version = versionOf(deps.assets);
  const served = new Map(
    [...deps.assets].map(([name, bytes]) => {
      const type = getMimeType(name);
      if (type === undefined)
        throw new Error(`asset of no known kind: ${name}`);
      return [name, { bytes, type }];
    }),
  );

  // What a page is set in. unsigned leaves out who is signed in, for when
  // finding it out is what failed.
  async function frame(c: Context<Env>, unsigned = false): Promise<Frame> {
    const { pathname, search } = new URL(c.req.url);
    return {
      language: languageOf(c.var.language),
      theme: themeOf(getCookie(c, THEME_COOKIE)),
      actor: unsigned
        ? undefined
        : await signedIn(c.req.raw, deps.resolveSession),
      // A form is not a page to come back to.
      path: c.req.method === "GET" ? `${pathname}${search}` : HOME,
      version,
    };
  }

  async function problem(
    c: Context<Env>,
    status: 403 | 404 | 500,
    title: Message,
    detail: Message,
  ) {
    const set = await frame(c, status === 500);
    return c.html(
      <Problem frame={set} title={title} detail={detail} />,
      status,
    );
  }

  // The spaces of whoever is signed in, those shared with them, and what
  // just kept them from creating one, if anything did.
  async function spaces(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    refused?: Refused<SpaceRefusal>,
  ) {
    return c.html(
      <Spaces
        frame={set}
        spaces={await deps.listMySpaces.execute({ actor })}
        shared={await deps.listSpacesSharedWithMe.execute({ actor })}
        mayCreate={deps.canCreateSpace.execute({ actor })}
        refused={refused}
      />,
      refused === undefined ? 200 : STATUS[refused.why],
    );
  }

  // What whoever is signed in sees of a space, and what just kept them
  // from adding a prototype to it, if anything did. The page of an address
  // with nothing when they see nothing of it.
  async function space(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: SpaceSlug,
    refused?: Refused<PrototypeRefusal>,
  ) {
    const viewed = await deps.viewSpace.execute({ actor, space: slug });
    if (!viewed.ok) return c.notFound();
    return c.html(
      <SpacePage
        frame={set}
        space={viewed.value.space}
        owned={viewed.value.owned}
        prototypes={viewed.value.prototypes}
        site={(id: PrototypeId) =>
          `${originAt(deps.origin, `${id}.${deps.prototypesDomain}`)}/`
        }
        refused={refused}
      />,
      refused === undefined ? 200 : STATUS[refused.why],
    );
  }

  const app = new Hono<Env>();
  app.use(pageHeaders());
  app.get(ASSET, (c) => {
    const asset = served.get(c.req.param("name"));
    if (asset === undefined || c.req.param("version") !== version) {
      // Not kept: a later set of files may be served there.
      return c.body(null, 404, { "cache-control": "no-store" });
    }
    return c.body(asset.bytes, 200, {
      "content-type": asset.type,
      "cache-control": FOR_GOOD,
    });
  });

  // A page shows what one person may see, as of now.
  app.use(async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });
  app.use(
    languageDetector({
      supportedLanguages: [...LANGUAGES],
      fallbackLanguage: LANGUAGES[0],
      order: ["cookie", "header"],
      lookupCookie: LANGUAGE_COOKIE,
      // The language is kept when someone chooses it, not when it is read.
      // The option takes false or a list: true is not a value it has, and
      // Hono reads it as false.
      // Stryker disable next-line BooleanLiteral: true is not of the type
      caches: false,
    }),
  );
  app.onError(async (error, c) => {
    deps.report(error);
    return problem(c, 500, failedTitle, failedDetail);
  });
  app.notFound((c) => problem(c, 404, notFoundTitle, notFoundDetail));
  app.use(async (c, next) =>
    mayChange(c.req.raw, deps.origin)
      ? next()
      : problem(c, 403, refusedTitle, refusedDetail),
  );
  app.use(
    bodyLimit({
      maxSize: MAX_FORM_SIZE,
      onError: (c) => c.body(null, 413),
    }),
  );

  app.get(HOME, async (c) => {
    const set = await frame(c);
    return set.actor === undefined
      ? c.html(<Home frame={set} />)
      : spaces(c, set, set.actor);
  });

  app.post(SPACES, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return c.redirect(signInFor(set.path), 303);
    const input = SpaceInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { name } = input.data;
    const created = await deps.createSpace.execute({ actor: set.actor, name });
    if (created.ok) return c.redirect(spacePath(created.value.slug), 303);
    if (created.error === "creator-not-allowed") {
      return problem(c, 403, refusedTitle, mayNotCreate);
    }
    return spaces(c, set, set.actor, { sent: name, why: created.error });
  });

  app.get(SPACE, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return c.redirect(signInFor(set.path), 303);
    const slug = parseSpaceSlug(c.req.param("slug"));
    return slug.ok ? space(c, set, set.actor, slug.value) : c.notFound();
  });

  app.post(SPACE_PROTOTYPES, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    // Back to the page of the form, once signed in.
    if (set.actor === undefined) {
      return c.redirect(signInFor(spacePath(slug.value)), 303);
    }
    const input = PrototypeInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { label } = input.data;
    const created = await deps.createPrototype.execute({
      actor: set.actor,
      space: slug.value,
      label,
    });
    if (created.ok) return c.redirect(spacePath(slug.value), 303);
    if (created.error === "space-not-found") return c.notFound();
    return space(c, set, set.actor, slug.value, {
      sent: label,
      why: created.error,
    });
  });

  app.post(PREFERENCES, async (c) => {
    const input = PreferencesInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { language, theme } = input.data;
    const kept = [
      ...(language === undefined ? [] : [languageCookie(language)]),
      ...(theme === undefined ? [] : [themeCookie(theme)]),
    ];
    for (const cookie of kept) {
      c.header("set-cookie", cookie, { append: true });
    }
    // Back to a page of this host, whatever the form says: what it names
    // is read as a path here, and an address that still leads elsewhere is
    // not followed.
    const back = URL.parse(`${deps.origin}${input.data.return}`);
    return c.redirect(back?.origin === deps.origin ? back.href : HOME, 303);
  });

  app.post(SIGN_OUT, async (c) => {
    const forget = await signOut(c.req.raw, deps.closeSession);
    for (const [name, value] of Object.entries(forget)) c.header(name, value);
    return c.redirect(HOME, 303);
  });

  return async (request) => app.fetch(request);
}
