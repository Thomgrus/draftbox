import { createHash } from "node:crypto";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { type LanguageVariables, languageDetector } from "hono/language";
import { getMimeType } from "hono/utils/mime";
import { z } from "zod";
import type {
  CloseSession,
  ResolveSession,
} from "../../../application/ports/driving.ts";
import { mayChange } from "../same-origin.ts";
import { pageHeaders } from "../secure-headers.ts";
import {
  NO_SESSION_COOKIE,
  presentedToken,
  signedIn,
} from "../session-cookie.ts";
import {
  failedDetail,
  failedTitle,
  type Message,
  notFoundDetail,
  notFoundTitle,
  refusedDetail,
  refusedTitle,
} from "./messages.ts";
import {
  LANGUAGE_COOKIE,
  LANGUAGES,
  languageCookie,
  languageOf,
  THEME_COOKIE,
  THEMES,
  themeCookie,
  themeOf,
} from "./preferences.ts";
import { ASSET, HOME, PREFERENCES, SIGN_OUT } from "./routes.ts";
import { Home } from "./views/home.tsx";
import type { Frame } from "./views/layout.tsx";
import { Problem } from "./views/problem.tsx";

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
  theme: z.enum(["system", ...THEMES]).optional(),
  return: z.string(),
});

// What tells one set of files from another: a few characters that change
// when a name or a byte does.
function versionOf(assets: Assets): string {
  const hash = createHash("sha256");
  const sorted = [...assets].toSorted(([one], [other]) =>
    one.localeCompare(other),
  );
  for (const [name, bytes] of sorted) hash.update(name).update(bytes);
  return hash.digest("hex").slice(0, 16);
}

type Env = { Variables: LanguageVariables };

// The pages of the application, as a function from a request to its
// response. Fails when a file of assets is of a kind it has no name for.
export function pages(deps: {
  readonly resolveSession: ResolveSession;
  readonly closeSession: CloseSession;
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

  async function frame(c: Context<Env>): Promise<Frame> {
    const { pathname, search } = new URL(c.req.url);
    return {
      language: languageOf(c.var.language),
      theme: themeOf(getCookie(c, THEME_COOKIE)),
      actor: await signedIn(c.req.raw, deps.resolveSession),
      path: `${pathname}${search}`,
      version,
    };
  }

  async function problem(
    c: Context<Env>,
    status: 403 | 404 | 500,
    title: Message,
    detail: Message,
    // Without the session, when reading it is what failed.
    shown?: Frame,
  ) {
    const set = shown ?? (await frame(c));
    return c.html(
      <Problem frame={set} title={title} detail={detail} />,
      status,
    );
  }

  const app = new Hono<Env>();
  app.use(pageHeaders());
  app.get(ASSET, (c) => {
    const asset = served.get(c.req.param("name"));
    if (asset === undefined || c.req.param("version") !== version) {
      return c.body(null, 404);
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
    return problem(c, 500, failedTitle, failedDetail, {
      language: languageOf(c.var.language),
      theme: themeOf(getCookie(c, THEME_COOKIE)),
      actor: undefined,
      path: HOME,
      version,
    });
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

  app.get(HOME, async (c) => c.html(<Home frame={await frame(c)} />));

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
    // Back to a page of this host, whatever the form says: an address that
    // leads elsewhere is not followed.
    const back = URL.parse(input.data.return, deps.origin);
    return c.redirect(back?.origin === deps.origin ? back.href : HOME, 303);
  });

  // Signing out does not require a session that still stands: a browser
  // whose session is over is told to forget it all the same.
  app.post(SIGN_OUT, async (c) => {
    const token = presentedToken(c.req.raw);
    if (token !== undefined) await deps.closeSession.execute({ token });
    c.header("set-cookie", NO_SESSION_COOKIE);
    // What this host's pages kept in the browser is not for who uses it
    // next. Not "cookies": that would reach every host of the domain this
    // one is registered under.
    c.header("clear-site-data", '"cache", "storage"');
    return c.redirect(HOME, 303);
  });

  return async (request) => app.fetch(request);
}
