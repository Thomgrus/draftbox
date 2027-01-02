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
  ConfirmProposal,
  CreatePrototype,
  CreateSpace,
  DeletePrototype,
  DeleteSpace,
  GrantAccess,
  ListAllowedAgents,
  ListSpaceAccess,
  ListSpaces,
  MakePrivate,
  MakePublic,
  RefuseProposal,
  RenameSpace,
  ResolveSession,
  RevokeAccess,
  RevokeAgent,
  ShowPreview,
  StandingOf,
  ViewOwnedSpace,
  ViewProposal,
  ViewPrototype,
  ViewSpace,
} from "../../../application/ports/driving.ts";
import type { ExplainVisit } from "../../../application/ports/visiting.ts";
import type { AccessTarget } from "../../../domain/access.ts";
import {
  type ProposalNumber,
  parseProposalNumber,
} from "../../../domain/access-proposal.ts";
import { parseClientId } from "../../../domain/agent.ts";
import { type Email, parseEmail } from "../../../domain/email.ts";
import {
  type Prototype,
  type PrototypeId,
  parsePrototypeId,
} from "../../../domain/prototype.ts";
import type { Space } from "../../../domain/space.ts";
import { parseSpaceSlug, type SpaceSlug } from "../../../domain/space.ts";
import { prototypeTarget, WHOLE_SPACE } from "../access-targets.ts";
import { type Exchange, exchangeOf } from "../authorization.ts";
import { PrototypeInput, SpaceInput } from "../inputs.ts";
import { pageAt, pagePathOf } from "../page-path.ts";
import { originAt } from "../pass-addresses.ts";
import { type Routed, telling } from "../routed.ts";
import { mayChange } from "../same-origin.ts";
import { applicationHeaders, pageHeaders } from "../secure-headers.ts";
import { signedIn, signOut } from "../session-cookie.ts";
import { STATUS } from "../statuses.ts";
import { type Goal, goalIn } from "../visits.ts";
import {
  JUST_DONE_ANCHOR,
  JUST_DONE_COOKIE,
  justDoneCookie,
  justDoneOn,
  NOTHING_JUST_DONE,
} from "./just-done.ts";
import {
  agentRequestFailedDetail,
  agentRequestOverDetail,
  agentRequestOverTitle,
  failedDetail,
  failedTitle,
  formFailedDetail,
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
import { preview } from "./preview.ts";
import type { PrivacySettings } from "./privacy-settings.ts";
import {
  AGENT_REQUEST,
  AGENT_REQUEST_FAILED,
  AGENT_REVOCATION,
  AGENTS,
  ASSET,
  agentRequestPath,
  FAILED,
  HOME,
  NEW_PROTOTYPE,
  NEW_SPACE,
  newPrototypePath,
  PREFERENCES,
  PRIVACY,
  PROPOSAL,
  PROTOTYPE,
  PROTOTYPE_ACCESS,
  PROTOTYPE_ACCESS_REMOVAL,
  PROTOTYPE_DELETION,
  PROTOTYPE_PREVIEW,
  PROTOTYPE_PUBLIC,
  PROTOTYPE_PUBLIC_REMOVAL,
  proposalPath,
  prototypePath,
  prototypePublicPath,
  SIGN_IN,
  SIGN_OUT,
  SPACE,
  SPACE_ACCESS,
  SPACE_ACCESS_REMOVAL,
  SPACE_DELETION,
  SPACE_SETTINGS,
  sectionOf,
  signInPath,
  spaceAccessPath,
  spaceDeletionPath,
  spacePath,
  spaceSettingsPath,
  UNFINISHED,
  VISIT,
  VISIT_SITE,
} from "./routes.ts";
import { toSignIn } from "./to-sign-in.tsx";
import { AccessPage } from "./views/access.tsx";
import {
  type AgentRequest,
  AgentRequestPage,
  type AnswerGoes,
} from "./views/agent-request.tsx";
import { AgentsPage } from "./views/agents.tsx";
import { PrototypeDeletionPage, SpaceDeletionPage } from "./views/deletion.tsx";
import { GoingOnPage, OpenApplicationPage } from "./views/going-on.tsx";
import { Home } from "./views/home.tsx";
import type { Frame } from "./views/layout.tsx";
import type { Refused } from "./views/parts.tsx";
import { PrivacyPage } from "./views/privacy.tsx";
import { Problem } from "./views/problem.tsx";
import { ProposalPage } from "./views/proposal.tsx";
import { OPEN_TO_ANCHOR, PrototypePage } from "./views/prototype.tsx";
import { PublicLinkPage } from "./views/public-link.tsx";
import { type RenameRefusal, SettingsPage } from "./views/settings.tsx";
import type { AccessRefusal } from "./views/sharing.tsx";
import {
  NewPrototypePage,
  type PrototypeRefusal,
  SpacePage,
} from "./views/space.tsx";
import {
  NewSpacePage,
  type OwnedSpaces,
  type SpaceRefusal,
  Spaces,
} from "./views/spaces.tsx";
import {
  NothingServedPage,
  NothingToOpenPage,
  ProposalOverPage,
  SignInToOpenPage,
  TryAgainPage,
} from "./views/visit.tsx";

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

// The button of a page where someone answers what a client asks: to act for
// them, or to have them give an access.
const DecisionInput = z.object({ decision: z.enum(["allow", "refuse"]) });

// Who to let into a space.
const AccessInput = z.object({ email: z.string() });

// Whose access to take back. Strict: a form that also names a prototype
// is refused, not read as one that takes back the whole space.
const RemovalInput = z.strictObject({ email: z.string() });

// The status of a page that tells why someone was not let in. The owner's
// own address is no address to let in.
const refusalStatus = (why: AccessRefusal) =>
  STATUS[why === "own-address" ? "invalid-email" : why];

// Which client to revoke.
const RevocationInput = z.object({ client: z.string() });

type Env = {
  Bindings: Partial<Exchange>;
  Variables: LanguageVariables & {
    // Set by the page that publishes a version, which runs a script.
    publishes?: true;
    // Who is signed in, once that was found out.
    actor?: Email | undefined;
  };
};

// The pages of the application, as a function from a request to its
// response. Fails when a file of assets is of a kind it has no name for.
export function pages(deps: {
  readonly resolveSession: ResolveSession;
  readonly closeSession: CloseSession;
  readonly canCreateSpace: CanCreateSpace;
  readonly standingOf: StandingOf;
  readonly createSpace: CreateSpace;
  readonly listSpaces: ListSpaces;
  readonly viewSpace: ViewSpace;
  readonly viewOwnedSpace: ViewOwnedSpace;
  readonly viewPrototype: ViewPrototype;
  readonly showPreview: ShowPreview;
  readonly explainVisit: ExplainVisit;
  readonly createPrototype: CreatePrototype;
  readonly makePublic: MakePublic;
  readonly makePrivate: MakePrivate;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
  readonly deletePrototype: DeletePrototype;
  readonly deleteSpace: DeleteSpace;
  readonly listSpaceAccess: ListSpaceAccess;
  readonly grantAccess: GrantAccess;
  readonly revokeAccess: RevokeAccess;
  readonly viewProposal: ViewProposal;
  readonly confirmProposal: ConfirmProposal;
  readonly refuseProposal: RefuseProposal;
  readonly renameSpace: RenameSpace;
  readonly listAllowedAgents: ListAllowedAgents;
  readonly revokeAgent: RevokeAgent;
  // What gives an agent its tokens, for the requests in progress that it
  // has a browser ask someone about. What it answers with resolves to where
  // the browser goes on.
  readonly authorizationServer: {
    readonly pending: (
      exchange: Exchange,
      uid: string,
      person: Email,
    ) => Promise<
      | {
          readonly asks: false;
          // Undefined unless they answered, then signed out.
          readonly answers: AnswerGoes | undefined;
          readonly goOn: () => Promise<string>;
        }
      | {
          readonly asks: true;
          readonly redirect: AnswerGoes;
          // Undefined when the request cannot go on after all.
          readonly question: () => Promise<AgentRequest | undefined>;
          readonly allow: () => Promise<string>;
          readonly refuse: () => Promise<string>;
        }
      | undefined
    >;
  };
  // The domain each prototype has its site at a subdomain of.
  readonly prototypesDomain: string;
  readonly origin: string;
  // Where a browser sends the contents of a version: the one address
  // besides its own host that a page may reach, spelled as a source of a
  // content security policy.
  readonly uploads: string;
  readonly assets: Assets;
  // What the installation says on the page about privacy. Without it, there
  // is no such page.
  readonly privacy: PrivacySettings | undefined;
  // Told each error that a request ends on without an answer of its own.
  readonly report: (error: unknown) => void;
  readonly routed?: Routed | undefined;
}): (request: Request, exchange?: Exchange) => Promise<Response> {
  const version = versionOf(deps.assets);
  const served = new Map(
    [...deps.assets].map(([name, bytes]) => {
      const type = getMimeType(name);
      if (type === undefined)
        throw new Error(`asset of no known kind: ${name}`);
      return [name, { bytes, type }];
    }),
  );

  // What a page is set in. Once something failed, who is signed in is told
  // if it was found out before, and not asked again: that may be what
  // failed.
  async function frame(c: Context<Env>, failed = false): Promise<Frame> {
    const { pathname, search } = new URL(c.req.url);
    if (!failed) {
      c.set("actor", await signedIn(c.req.raw, deps.resolveSession));
    }
    return {
      language: languageOf(c.var.language),
      theme: themeOf(getCookie(c, THEME_COOKIE)),
      actor: c.var.actor,
      // A form is not a page to come back to.
      path: c.req.method === "GET" ? `${pathname}${search}` : HOME,
      section: sectionOf(pathname),
      version,
      privacy: deps.privacy !== undefined,
    };
  }

  // Where the site of a prototype is.
  const siteOf = (id: PrototypeId) =>
    `${originAt(deps.origin, `${id}.${deps.prototypesDomain}`)}/`;

  async function problem(
    c: Context<Env>,
    status: 400 | 403 | 404,
    title: Message,
    detail: Message,
  ) {
    const set = await frame(c);
    return c.html(
      <Problem frame={set} title={title} detail={detail} />,
      status,
    );
  }

  // The spaces of whoever is signed in, and those shared with them.
  async function spaces(c: Context<Env>, set: Frame, actor: Email) {
    const { owned, shared } = await deps.listSpaces.execute({ actor });
    const mine = (): OwnedSpaces | undefined => {
      if (deps.canCreateSpace.execute({ actor })) {
        return { mayCreate: true, spaces: owned };
      }
      const [first, ...others] = owned;
      return first && { mayCreate: false, spaces: [first, ...others] };
    };
    return c.html(
      <Spaces
        frame={set}
        actor={actor}
        owned={mine()}
        shared={shared}
        publicLinks={deps.publicLinks}
      />,
    );
  }

  // The page that creates a space, for who may, and what just kept them
  // from creating one, if anything did.
  const newSpace = (
    c: Context<Env>,
    set: Frame,
    refused?: Refused<SpaceRefusal>,
  ) =>
    c.html(
      <NewSpacePage frame={set} refused={refused} />,
      refused === undefined ? 200 : STATUS[refused.why],
    );

  // What whoever is signed in sees of a space. The page of an address with
  // nothing when they see nothing of it.
  async function space(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: SpaceSlug,
  ) {
    const viewed = await deps.viewSpace.execute({ actor, space: slug });
    if (!viewed.ok) return c.notFound();
    return c.html(
      <SpacePage
        frame={set}
        space={viewed.value.space}
        owned={viewed.value.owned}
        prototypes={viewed.value.prototypes.map((prototype) => ({
          ...prototype,
          latest: prototype.latest && {
            ...prototype.latest,
            site: siteOf(prototype.id),
          },
        }))}
        publicLinks={deps.publicLinks}
      />,
    );
  }

  // The page that adds a prototype to a space, for its owner, and what just
  // kept them from adding one, if anything did. The page of an address with
  // nothing for anyone else.
  async function newPrototype(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: SpaceSlug,
    refused?: Refused<PrototypeRefusal>,
  ) {
    const viewed = await ownedSpace(actor, slug);
    if (viewed === undefined) return c.notFound();
    return c.html(
      <NewPrototypePage frame={set} space={viewed.space} refused={refused} />,
      refused === undefined ? 200 : STATUS[refused.why],
    );
  }

  // What the owner of the space at slug sees of it. Nothing for anyone
  // else.
  async function ownedSpace(actor: Email, slug: SpaceSlug) {
    const viewed = await deps.viewOwnedSpace.execute({ actor, space: slug });
    return viewed.ok ? viewed.value : undefined;
  }

  // The prototype of a space, with the space, for the owner of the space.
  // Nothing for anyone else, nor when the space does not hold it.
  async function owned(
    actor: Email,
    slug: SpaceSlug,
    prototypeId: PrototypeId,
  ): Promise<
    { readonly space: Space; readonly prototype: Prototype } | undefined
  > {
    const viewed = await ownedSpace(actor, slug);
    if (viewed === undefined) return undefined;
    const prototype = viewed.prototypes.find((one) => one.id === prototypeId);
    return prototype && { space: viewed.space, prototype };
  }

  // The space and the prototype that an address names, when what it
  // names them by is spelled as a slug and as an id.
  function named(slug: string, id: string) {
    const space = parseSpaceSlug(slug);
    const target = prototypeTarget(id);
    return space.ok && target !== undefined
      ? { space: space.value, target }
      : undefined;
  }

  // Has the answer set this cookie, beside any other it sets.
  function addCookie(c: Context<Env>, cookie: string) {
    c.header("set-cookie", cookie, { append: true });
  }

  // What was just done on the page at path, which tells it once.
  function justDone(c: Context<Env>, path: string) {
    const held = getCookie(c, JUST_DONE_COOKIE);
    const done = held === undefined ? undefined : justDoneOn(path, held);
    if (done !== undefined) addCookie(c, NOTHING_JUST_DONE);
    return done;
  }

  // Who the owner of a space let into it, and what just kept them from
  // letting someone in, if anything did. The page of an address with
  // nothing for anyone else.
  async function access(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: SpaceSlug,
    refused?: Refused<AccessRefusal>,
  ) {
    const listed = await deps.listSpaceAccess.execute({ actor, space: slug });
    if (!listed.ok) return c.notFound();
    return c.html(
      <AccessPage
        frame={set}
        space={listed.value.space}
        viewers={listed.value.viewers}
        openToAnyone={listed.value.openToAnyone}
        shares={listed.value.shares}
        address={`${deps.origin}${spacePath(slug)}`}
        refused={refused}
        done={refused ? undefined : justDone(c, spaceAccessPath(slug))}
      />,
      refused === undefined ? 200 : refusalStatus(refused.why),
    );
  }

  // What the owner of a space sees of the prototype an address names in it,
  // and what just kept them from sharing it, if anything did. Anyone else,
  // and whoever asks at an address whose space does not hold the
  // prototype, gets the page of an address with nothing.
  async function prototypePage(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: string,
    id: string,
    refused?: Refused<AccessRefusal>,
  ) {
    const prototypeId = parsePrototypeId(id);
    if (!prototypeId.ok) return c.notFound();
    const viewed = await deps.viewPrototype.execute({
      actor,
      prototypeId: prototypeId.value,
    });
    // The address names the space too: none but the one that holds it.
    if (!viewed.ok || viewed.value.space.slug !== slug) return c.notFound();
    c.set("publishes", true);
    const page = prototypePath(viewed.value.space.slug, prototypeId.value);
    return c.html(
      <PrototypePage
        frame={set}
        {...viewed.value}
        site={siteOf(prototypeId.value)}
        publicLinks={deps.publicLinks}
        refused={refused}
        done={refused ? undefined : justDone(c, page)}
      />,
      refused === undefined ? 200 : refusalStatus(refused.why),
    );
  }

  // Sends the owner who just gave email an access to page, which tells it.
  function toldGiven(c: Context<Env>, page: string, email: Email) {
    addCookie(c, justDoneCookie(page, { did: "gave", email }));
    return c.redirect(`${page}#${JUST_DONE_ANCHOR}`, 303);
  }

  // Lets the address a form sent view target in space, for actor, the
  // owner, and sends them to page; or answers with again, told what kept
  // that from being done.
  async function letIn(
    c: Context<Env>,
    actor: Email,
    space: SpaceSlug,
    target: AccessTarget,
    page: string,
    again: (refused: Refused<AccessRefusal>) => Promise<Response>,
  ) {
    const input = AccessInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const sent = input.data.email;
    const email = parseEmail(sent);
    if (!email.ok) return again({ sent, why: email.error });
    // Letting the owner in changes nothing, and would be told as done.
    if (email.value === actor) return again({ sent, why: "own-address" });
    const granted = await deps.grantAccess.execute({
      actor,
      space,
      email: email.value,
      target,
    });
    if (granted.ok) return toldGiven(c, page, email.value);
    if (granted.error === "space-not-found") return c.notFound();
    return again({ sent, why: granted.error });
  }

  // Takes back what the address a form sent views of target in space, for
  // actor, the owner, and sends them to page, which tells it only if there
  // was anything to take back.
  async function takeBack(
    c: Context<Env>,
    actor: Email,
    space: SpaceSlug,
    target: AccessTarget,
    page: string,
  ) {
    const input = RemovalInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const email = parseEmail(input.data.email);
    if (!email.ok) return c.body(null, 400);
    const revoked = await deps.revokeAccess.execute({
      actor,
      space,
      email: email.value,
      target,
    });
    if (!revoked.ok) return c.notFound();
    if (revoked.value.changed) {
      const done = { did: "took-back", email: email.value } as const;
      addCookie(c, justDoneCookie(page, done));
    }
    return c.redirect(`${page}#${JUST_DONE_ANCHOR}`, 303);
  }

  // The settings of a space, for its owner, and what just kept them from
  // renaming it, if anything did. The page of an address with nothing for
  // anyone else.
  async function settings(
    c: Context<Env>,
    set: Frame,
    actor: Email,
    slug: SpaceSlug,
    refused?: Refused<RenameRefusal>,
  ) {
    const viewed = await ownedSpace(actor, slug);
    if (viewed === undefined) return c.notFound();
    return c.html(
      <SettingsPage frame={set} space={viewed.space} refused={refused} />,
      refused === undefined ? 200 : STATUS[refused.why],
    );
  }

  // The page of a request of a client that is over, that began in another
  // browser or that is someone else's to answer: which, it does not tell.
  const over = (c: Context<Env>) =>
    problem(c, 404, agentRequestOverTitle, agentRequestOverDetail);

  // The page of a request that the authorization server cannot go on with
  // nor answer the client about.
  const failed = (c: Context<Env>) =>
    problem(c, 400, agentRequestOverTitle, agentRequestFailedDetail);

  const app = new Hono<Env>();
  app.use(telling(deps.routed));
  // Before what goes for the pages alone.
  app.get(PROTOTYPE_PREVIEW, applicationHeaders(), preview(deps));
  const plain = pageHeaders();
  const publishing = pageHeaders(deps.uploads);
  app.use(async (c, next) => {
    await plain(c, next);
    // Said again, for the one page that runs a script.
    if (c.var.publishes) await publishing(c, async () => {});
  });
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
      caches: false,
    }),
  );
  app.onError(async (error, c) => {
    deps.report(error);
    const set = await frame(c, true);
    // Asking for a page again changes nothing. A form may have done what it
    // asks for before it failed.
    const page = pagePathOf(set.path);
    const told =
      c.req.method === "GET"
        ? { detail: failedDetail, again: page && pageAt(deps.origin, page) }
        : { detail: formFailedDetail };
    return c.html(<Problem frame={set} title={failedTitle} {...told} />, 500);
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
      ? c.html(<Home frame={set} publicLinks={deps.publicLinks} />)
      : spaces(c, set, set.actor);
  });

  app.get(NEW_SPACE, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    return deps.canCreateSpace.execute({ actor: set.actor })
      ? newSpace(c, set)
      : problem(c, 403, refusedTitle, mayNotCreate);
  });

  app.post(NEW_SPACE, async (c) => {
    const set = await frame(c);
    // Back to the page of the form, once signed in.
    if (set.actor === undefined) return toSignIn(c, set, NEW_SPACE);
    const input = SpaceInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { name } = input.data;
    const created = await deps.createSpace.execute({ actor: set.actor, name });
    if (created.ok) return c.redirect(spacePath(created.value.slug), 303);
    if (created.error === "creator-not-allowed") {
      return problem(c, 403, refusedTitle, mayNotCreate);
    }
    return newSpace(c, set, { sent: name, why: created.error });
  });

  app.get(SPACE, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    return set.actor === undefined
      ? toSignIn(c, set, set.path)
      : space(c, set, set.actor, slug.value);
  });

  app.get(NEW_PROTOTYPE, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    return set.actor === undefined
      ? toSignIn(c, set, set.path)
      : newPrototype(c, set, set.actor, slug.value);
  });

  app.post(NEW_PROTOTYPE, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    // Back to the page of the form, once signed in.
    if (set.actor === undefined) {
      return toSignIn(c, set, newPrototypePath(slug.value));
    }
    const input = PrototypeInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { label } = input.data;
    const created = await deps.createPrototype.execute({
      actor: set.actor,
      space: slug.value,
      label,
    });
    // Where it is published.
    if (created.ok) {
      return c.redirect(prototypePath(slug.value, created.value.id), 303);
    }
    if (created.error === "space-not-found") return c.notFound();
    return newPrototype(c, set, set.actor, slug.value, {
      sent: label,
      why: created.error,
    });
  });

  app.get(PROTOTYPE, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const { slug, id } = c.req.param();
    return prototypePage(c, set, set.actor, slug, id);
  });

  app.post(PROTOTYPE_ACCESS, async (c) => {
    const set = await frame(c);
    const { slug, id } = c.req.param();
    const at = named(slug, id);
    if (at === undefined) return c.notFound();
    const { space, target } = at;
    const page = prototypePath(space, target.prototypeId);
    if (set.actor === undefined) return toSignIn(c, set, page);
    const { actor } = set;
    // Not even the form is read for anyone but the owner, so that what
    // they send tells them nothing of what exists.
    if ((await owned(actor, space, target.prototypeId)) === undefined) {
      return c.notFound();
    }
    return letIn(c, actor, space, target, page, (refused) =>
      prototypePage(c, set, actor, slug, id, refused),
    );
  });

  app.post(PROTOTYPE_ACCESS_REMOVAL, async (c) => {
    const set = await frame(c);
    const at = named(c.req.param("slug"), c.req.param("id"));
    if (at === undefined) return c.notFound();
    const { space, target } = at;
    const page = prototypePath(space, target.prototypeId);
    if (set.actor === undefined) return toSignIn(c, set, page);
    // As for the form that shares it.
    if ((await owned(set.actor, space, target.prototypeId)) === undefined) {
      return c.notFound();
    }
    return takeBack(c, set.actor, space, target, page);
  });

  app.get(PROTOTYPE_PUBLIC, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const { actor } = set;
    const at = named(c.req.param("slug"), c.req.param("id"));
    if (at === undefined || !deps.publicLinks) return c.notFound();
    const found = await owned(actor, at.space, at.target.prototypeId);
    if (found === undefined) return c.notFound();
    const agents = await deps.listAllowedAgents.execute({ actor });
    return c.html(
      <PublicLinkPage
        frame={set}
        space={found.space}
        prototype={found.prototype}
        site={siteOf(found.prototype.id)}
        publishers={agents.filter(({ scopes }) => scopes.has("publish"))}
      />,
    );
  });

  // Does to a prototype what its owner asks with a form that holds nothing,
  // and sends them to where its page tells whom it opens to. Who has to sign
  // in first comes back to the page that leads from does.
  async function opening(
    c: Context<Env, typeof PROTOTYPE_PUBLIC | typeof PROTOTYPE_PUBLIC_REMOVAL>,
    use: Pick<MakePublic | MakePrivate, "execute">,
    from: (space: SpaceSlug, id: PrototypeId) => string,
  ) {
    const set = await frame(c);
    const at = named(c.req.param("slug"), c.req.param("id"));
    if (at === undefined) return c.notFound();
    const { space, target } = at;
    const { prototypeId } = target;
    if (set.actor === undefined) {
      return toSignIn(c, set, from(space, prototypeId));
    }
    // The address names the space too: none but the one that holds it.
    if ((await owned(set.actor, space, prototypeId)) === undefined) {
      return c.notFound();
    }
    const done = await use.execute({ actor: set.actor, prototypeId });
    return done.ok
      ? c.redirect(
          `${prototypePath(space, prototypeId)}#${OPEN_TO_ANCHOR}`,
          303,
        )
      : c.notFound();
  }

  app.post(PROTOTYPE_PUBLIC, (c) =>
    opening(c, deps.makePublic, prototypePublicPath),
  );

  app.post(PROTOTYPE_PUBLIC_REMOVAL, (c) =>
    opening(c, deps.makePrivate, prototypePath),
  );

  app.get(PROTOTYPE_DELETION, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const at = named(c.req.param("slug"), c.req.param("id"));
    if (at === undefined) return c.notFound();
    const found = await owned(set.actor, at.space, at.target.prototypeId);
    if (found === undefined) return c.notFound();
    return c.html(
      <PrototypeDeletionPage
        frame={set}
        space={found.space}
        prototype={found.prototype}
        site={siteOf(found.prototype.id)}
      />,
    );
  });

  app.post(PROTOTYPE_DELETION, async (c) => {
    const set = await frame(c);
    // Back to the page that asks, once signed in.
    if (set.actor === undefined) {
      return toSignIn(c, set, new URL(c.req.url).pathname);
    }
    const at = named(c.req.param("slug"), c.req.param("id"));
    if (at === undefined) return c.notFound();
    const found = await owned(set.actor, at.space, at.target.prototypeId);
    if (found === undefined) return c.notFound();
    const deleted = await deps.deletePrototype.execute({
      actor: set.actor,
      prototypeId: found.prototype.id,
    });
    return deleted.ok
      ? c.redirect(spacePath(found.space.slug), 303)
      : c.notFound();
  });

  app.get(SPACE_ACCESS, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    return set.actor === undefined
      ? toSignIn(c, set, set.path)
      : access(c, set, set.actor, slug.value);
  });

  app.post(SPACE_ACCESS, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    const page = spaceAccessPath(slug.value);
    if (set.actor === undefined) return toSignIn(c, set, page);
    const { actor } = set;
    // Not even the form is read for anyone but the owner, so that what
    // they send tells them nothing of what exists.
    if ((await ownedSpace(actor, slug.value)) === undefined) {
      return c.notFound();
    }
    return letIn(c, actor, slug.value, WHOLE_SPACE, page, (refused) =>
      access(c, set, actor, slug.value, refused),
    );
  });

  app.post(SPACE_ACCESS_REMOVAL, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    const page = spaceAccessPath(slug.value);
    if (set.actor === undefined) return toSignIn(c, set, page);
    // As for the form that lets someone in.
    if ((await ownedSpace(set.actor, slug.value)) === undefined) {
      return c.notFound();
    }
    return takeBack(c, set.actor, slug.value, WHOLE_SPACE, page);
  });

  app.get(SPACE_SETTINGS, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    return set.actor === undefined
      ? toSignIn(c, set, set.path)
      : settings(c, set, set.actor, slug.value);
  });

  app.post(SPACE_SETTINGS, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    const page = spaceSettingsPath(slug.value);
    if (set.actor === undefined) return toSignIn(c, set, page);
    const input = SpaceInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { name } = input.data;
    const renamed = await deps.renameSpace.execute({
      actor: set.actor,
      space: slug.value,
      name,
    });
    if (renamed.ok) return c.redirect(page, 303);
    if (renamed.error === "space-not-found") return c.notFound();
    return settings(c, set, set.actor, slug.value, {
      sent: name,
      why: renamed.error,
    });
  });

  app.get(SPACE_DELETION, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const viewed = await ownedSpace(set.actor, slug.value);
    if (viewed === undefined) return c.notFound();
    return c.html(
      <SpaceDeletionPage
        frame={set}
        space={viewed.space}
        prototypes={viewed.prototypes.length}
      />,
    );
  });

  app.post(SPACE_DELETION, async (c) => {
    const set = await frame(c);
    const slug = parseSpaceSlug(c.req.param("slug"));
    if (!slug.ok) return c.notFound();
    // Back to the page that asks, once signed in.
    if (set.actor === undefined) {
      return toSignIn(c, set, spaceDeletionPath(slug.value));
    }
    const deleted = await deps.deleteSpace.execute({
      actor: set.actor,
      space: slug.value,
    });
    return deleted.ok ? c.redirect(HOME, 303) : c.notFound();
  });

  app.get(AGENTS, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const agents = await deps.listAllowedAgents.execute({ actor: set.actor });
    const standing = await deps.standingOf.execute({ actor: set.actor });
    return c.html(
      <AgentsPage
        frame={set}
        agents={agents}
        standing={standing}
        publicLinks={deps.publicLinks}
      />,
    );
  });

  app.post(AGENT_REVOCATION, async (c) => {
    const set = await frame(c);
    if (set.actor === undefined) return toSignIn(c, set, AGENTS);
    const input = RevocationInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const client = parseClientId(input.data.client);
    if (!client.ok) return c.body(null, 400);
    await deps.revokeAgent.execute({ actor: set.actor, client: client.value });
    // The same whatever there was to revoke: the list tells what is left.
    return c.redirect(AGENTS, 303);
  });

  // The request of a client that the address names, for actor, if it waits
  // for them on this browser.
  async function requested(c: Context<Env>, uid: string, actor: Email) {
    const exchange = exchangeOf(c.env);
    return exchange && deps.authorizationServer.pending(exchange, uid, actor);
  }

  app.get(AGENT_REQUEST, async (c) => {
    const set = await frame(c);
    // Back here once signed in: the request waits meanwhile.
    if (set.actor === undefined) return toSignIn(c, set, set.path);
    const uid = c.req.param("uid");
    const pending = await requested(c, uid, set.actor);
    if (pending === undefined) return over(c);
    if (!pending.asks) {
      const next = await pending.goOn();
      return pending.answers?.local === "application"
        ? c.html(<OpenApplicationPage frame={set} next={next} />)
        : c.redirect(next, 303);
    }
    const request = await pending.question();
    if (request === undefined) return failed(c);
    return c.html(
      <AgentRequestPage
        frame={set}
        uid={uid}
        person={set.actor}
        standing={await deps.standingOf.execute({ actor: set.actor })}
        request={request}
        redirect={pending.redirect}
        publicLinks={deps.publicLinks}
      />,
    );
  });

  app.post(AGENT_REQUEST, async (c) => {
    const set = await frame(c);
    const uid = c.req.param("uid");
    // Back to the page that asks, once signed in.
    if (set.actor === undefined) {
      return toSignIn(c, set, agentRequestPath(uid));
    }
    const input = DecisionInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const pending = await requested(c, uid, set.actor);
    // An answer is given to a question.
    if (!pending?.asks) return over(c);
    const Next =
      pending.redirect.local === "application"
        ? OpenApplicationPage
        : GoingOnPage;
    const next = await pending[input.data.decision]();
    return c.html(<Next frame={set} next={next} />);
  });

  // What someone finds where nothing is theirs to answer, whatever the
  // reason.
  const nothingProposed = (
    c: Context<Env>,
    set: Frame,
    actor: Email,
    number: ProposalNumber,
  ) =>
    c.html(<ProposalOverPage frame={{ ...set, actor }} number={number} />, 404);

  app.get(PROPOSAL, async (c) => {
    const set = await frame(c);
    const number = parseProposalNumber(c.req.param("number"));
    if (!number.ok) return c.notFound();
    const { actor } = set;
    if (actor === undefined) return toSignIn(c, set, set.path);
    const viewed = await deps.viewProposal.execute({
      actor,
      number: number.value,
    });
    return viewed.ok
      ? c.html(
          <ProposalPage
            frame={set}
            number={number.value}
            proposal={viewed.value}
          />,
        )
      : nothingProposed(c, set, actor, number.value);
  });

  app.post(PROPOSAL, async (c) => {
    const set = await frame(c);
    const parsed = parseProposalNumber(c.req.param("number"));
    if (!parsed.ok) return c.notFound();
    const number = parsed.value;
    const { actor } = set;
    // Back to the page that asks, once signed in.
    if (actor === undefined) return toSignIn(c, set, proposalPath(number));
    const input = DecisionInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    if (input.data.decision === "refuse") {
      const refused = await deps.refuseProposal.execute({ actor, number });
      if (!refused.ok) return nothingProposed(c, set, actor, number);
      const { space, prototypeId } = refused.value;
      return c.redirect(prototypePath(space, prototypeId), 303);
    }
    const confirmed = await deps.confirmProposal.execute({ actor, number });
    if (!confirmed.ok) return nothingProposed(c, set, actor, number);
    const { space, prototypeId, email, given } = confirmed.value;
    return given
      ? toldGiven(c, prototypePath(space, prototypeId), email)
      : prototypePage(c, set, actor, space, prototypeId, {
          sent: email,
          why: "too-many-grants",
        });
  });

  // Where the authorization server sends a browser that it cannot send
  // back to the client that asked.
  app.get(AGENT_REQUEST_FAILED, failed);

  // Where who cannot open a prototype is sent, whatever the reason. Nothing
  // but the prototype comes with them: the page finds out what they may be
  // told from who they are here, and tells anyone who may not view it the
  // same as if it did not exist.
  app.get(VISIT, async (c) => {
    const id = parsePrototypeId(c.req.param("id"));
    if (!id.ok) return c.notFound();
    const prototypeId = id.value;
    const site = siteOf(prototypeId);
    const set = await frame(c);
    const { actor } = set;
    const told = await deps.explainVisit.execute({
      visitor:
        actor === undefined
          ? { kind: "anyone" }
          : { kind: "person", email: actor },
      prototypeId,
    });
    return c.html(
      told.ok ? (
        <NothingServedPage frame={set} site={site} {...told.value} />
      ) : actor === undefined ? (
        // Not sent to sign in: a browser that keeps no session would go
        // round.
        <SignInToOpenPage frame={set} site={site} />
      ) : (
        <NothingToOpenPage
          frame={{ ...set, actor }}
          prototypeId={prototypeId}
        />
      ),
      404,
    );
  });

  // Told without asking whether there is such a prototype: its address is
  // made of its id alone.
  app.get(VISIT_SITE, (c) => {
    const id = parsePrototypeId(c.req.param("id"));
    return id.ok ? c.redirect(siteOf(id.value), 303) : c.notFound();
  });

  // Where someone tries again to get where they were going.
  function again(goal: Goal | undefined): string {
    if (goal === undefined) return SIGN_IN;
    return "page" in goal
      ? signInPath(goal.page, goal.account)
      : siteOf(goal.prototypeId);
  }

  app.get(UNFINISHED, async (c) => {
    const goal = goalIn(new URL(c.req.url).searchParams);
    return c.html(
      <TryAgainPage
        frame={await frame(c)}
        why="unfinished"
        again={again(goal)}
      />,
    );
  });

  // Says nothing of who is signed in: finding it out may be what failed.
  app.get(FAILED, async (c) => {
    const goal = goalIn(new URL(c.req.url).searchParams);
    return c.html(
      <TryAgainPage
        frame={await frame(c, true)}
        why="failed"
        again={again(goal)}
      />,
    );
  });

  app.get(PRIVACY, async (c) =>
    deps.privacy === undefined
      ? c.notFound()
      : c.html(
          <PrivacyPage
            frame={await frame(c)}
            settings={deps.privacy}
            publicLinks={deps.publicLinks}
          />,
        ),
  );

  app.post(PREFERENCES, async (c) => {
    const input = PreferencesInput.safeParse(await c.req.parseBody());
    if (!input.success) return c.body(null, 400);
    const { language, theme } = input.data;
    const kept = [
      ...(language === undefined ? [] : [languageCookie(language)]),
      ...(theme === undefined ? [] : [themeCookie(theme)]),
    ];
    for (const cookie of kept) {
      addCookie(c, cookie);
    }
    const back = pagePathOf(input.data.return);
    // The home page is there for everyone.
    if (back === undefined || back === HOME) return c.redirect(HOME, 303);
    const next = pageAt(deps.origin, back);
    const set = await frame(c);
    if (set.actor !== undefined) return c.redirect(next, 303);
    // The page may send who is not signed in to sign in, which this form
    // is then no part of. Shown as was just chosen.
    const chosen = {
      ...set,
      language: language ?? set.language,
      theme: theme === undefined ? set.theme : themeOf(theme),
    };
    return c.html(<GoingOnPage frame={chosen} next={next} />);
  });

  app.post(SIGN_OUT, async (c) => {
    const forget = await signOut(c.req.raw, deps.closeSession);
    for (const [name, value] of Object.entries(forget)) c.header(name, value);
    return c.redirect(HOME, 303);
  });

  return async (request, exchange) => app.fetch(request, exchange ?? {});
}
