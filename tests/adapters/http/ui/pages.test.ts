import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, test } from "vitest";
import type { Exchange } from "../../../../src/adapters/http/authorization.ts";
import { pages } from "../../../../src/adapters/http/ui/pages.tsx";
import { parsePrivacySettings } from "../../../../src/adapters/http/ui/privacy-settings.ts";
import * as routes from "../../../../src/adapters/http/ui/routes.ts";
import type { AgentRequest } from "../../../../src/adapters/http/ui/views/agent-request.tsx";
import { randomProposalNumbers } from "../../../../src/adapters/system/session-tokens.ts";
import {
  confirmProposal,
  proposeAccess,
  refuseProposal,
  viewProposal,
} from "../../../../src/application/access-proposal.ts";
import { canCreateSpace } from "../../../../src/application/can-create-space.ts";
import { createPrototype } from "../../../../src/application/create-prototype.ts";
import { createSpace } from "../../../../src/application/create-space.ts";
import { deletePrototype } from "../../../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../../../src/application/delete-space.ts";
import { explainVisit } from "../../../../src/application/explain-visit.ts";
import { grantAccess } from "../../../../src/application/grant-access.ts";
import { listAllowedAgents } from "../../../../src/application/list-allowed-agents.ts";
import { listMySpaces } from "../../../../src/application/list-my-spaces.ts";
import { listSpaceAccess } from "../../../../src/application/list-space-access.ts";
import { listSpaces } from "../../../../src/application/list-spaces.ts";
import { listSpacesSharedWithMe } from "../../../../src/application/list-spaces-shared-with-me.ts";
import {
  makePrivate,
  makePublic,
} from "../../../../src/application/open-prototype.ts";
import type { ProposalView } from "../../../../src/application/ports/driving.ts";
import { renameSpace } from "../../../../src/application/rename-space.ts";
import { revokeAccess } from "../../../../src/application/revoke-access.ts";
import { revokeAgent } from "../../../../src/application/revoke-agent.ts";
import { showPreview } from "../../../../src/application/show-preview.ts";
import { standingOf } from "../../../../src/application/standing-of.ts";
import { viewPrototype } from "../../../../src/application/view-prototype.ts";
import {
  viewOwnedSpace,
  viewSpace,
} from "../../../../src/application/view-space.ts";
import { type AccessTarget, grant } from "../../../../src/domain/access.ts";
import {
  allowed,
  clientNameOf,
  parseClientId,
} from "../../../../src/domain/agent.ts";
import {
  parseEmail,
  parseProposedEmail,
} from "../../../../src/domain/email.ts";
import {
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../../../src/domain/space.ts";
import { parseManifest } from "../../../../src/domain/version.ts";
import { inMemoryStore } from "../../../application/in-memory-store.ts";
import type { Allowed } from "../../../contracts/agent-grant-repository.ts";
import { publishIn } from "../../../contracts/store.ts";
import { pictureOf } from "../../../picture.ts";
import { signIn } from "../../../signed-in.ts";
import { unwrap } from "../../../unwrap.ts";
import {
  APPLICATION_HEADERS,
  PAGE_HEADERS,
  publishingPageHeaders,
} from "../expected-headers.ts";
import { noAuthorizationServer } from "../no-authorization-server.ts";

const ORIGIN = "https://draftbox.example";
const owner = "owner@example.com";
// Signs in like anyone, and may not create spaces.
const outsider = "outsider@example.com";
// Signs in like anyone, and may.
const another = "another@example.com";
const UPLOADS = "https://storage.example/files/bucket/";
const STYLES = new TextEncoder().encode("body { margin: 0; }");
const ICON = new TextEncoder().encode("<svg/>");
const ASSETS = new Map([
  ["styles.css", STYLES],
  ["icon.svg", ICON],
]);

type Asked = {
  readonly method?: string;
  readonly as?: string;
  readonly cookies?: readonly string[];
  readonly accept?: string;
  readonly origin?: string | null;
  readonly from?: string;
  readonly form?: Record<string, string>;
  // What Node made of the request, when a server of Node took it.
  readonly exchange?: Exchange;
};

function setup(overrides: Partial<Parameters<typeof pages>[0]> = {}) {
  const store = inMemoryStore();
  const session = signIn(store, { now: () => new Date() });
  const reported: unknown[] = [];
  // When the next space is created, a day later each time.
  let day = 4;
  const clock = {
    now() {
      day += 1;
      return new Date(Date.UTC(2026, 2, day, 23, 30));
    },
  };
  let drawn = 0;
  let added = 0;
  const ids = {
    spaceSlug() {
      drawn += 1;
      return unwrap(parseSpaceSlug(`space${drawn}`.padEnd(12, "x")));
    },
    prototypeId() {
      added += 1;
      return unwrap(parsePrototypeId(`proto${added}`.padEnd(12, "x")));
    },
  };
  // Who may not create spaces, which a test may change.
  const barred = new Set<string>([outsider]);
  const creators = { includes: (actor: string) => !barred.has(actor) };
  const proposing = { ...store, proposalNumbers: randomProposalNumbers };
  const page = pages({
    resolveSession: session.resolveSession,
    closeSession: session.closeSession,
    canCreateSpace: canCreateSpace({ creators }),
    standingOf: standingOf({ ...store, creators }),
    createSpace: createSpace({ ...store, ids, clock, creators }),
    listSpaces: listSpaces({
      listMySpaces: listMySpaces(store),
      listSpacesSharedWithMe: listSpacesSharedWithMe(store),
      access: store.access,
    }),
    viewSpace: viewSpace(store),
    viewOwnedSpace: viewOwnedSpace(store),
    viewPrototype: viewPrototype(store),
    explainVisit: explainVisit(store),
    showPreview: showPreview(store),
    createPrototype: createPrototype({ ...store, ids, clock }),
    makePublic: makePublic({ ...store, clock }),
    makePrivate: makePrivate(store),
    publicLinks: store.publicLinks,
    deletePrototype: deletePrototype({ ...store, clock }),
    deleteSpace: deleteSpace({ ...store, clock }),
    listSpaceAccess: listSpaceAccess(store),
    grantAccess: grantAccess(store),
    revokeAccess: revokeAccess(store),
    renameSpace: renameSpace(store),
    listAllowedAgents: listAllowedAgents(store),
    revokeAgent: revokeAgent(store),
    viewProposal: viewProposal(proposing),
    confirmProposal: confirmProposal({
      ...proposing,
      grantAccess: grantAccess(store),
    }),
    refuseProposal: refuseProposal(proposing),
    prototypesDomain: "prototypes.example",
    origin: ORIGIN,
    uploads: UPLOADS,
    assets: ASSETS,
    authorizationServer: noAuthorizationServer,
    privacy: undefined,
    report: (error) => reported.push(error),
    ...overrides,
  });
  async function ask(path: string, asked: Asked = {}) {
    const method = asked.method ?? "GET";
    const origin = asked.origin === undefined ? ORIGIN : asked.origin;
    const cookies = [
      ...(asked.cookies ?? []),
      ...(asked.as === undefined ? [] : [await session.cookie(asked.as)]),
    ];
    const response = await page(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(cookies.length > 0 && { cookie: cookies.join("; ") }),
          ...(asked.accept !== undefined && {
            "accept-language": asked.accept,
          }),
          ...(method !== "GET" && origin !== null && { origin }),
          ...(asked.from !== undefined && { "sec-fetch-site": asked.from }),
        },
        ...(asked.form !== undefined && {
          body: new URLSearchParams(asked.form),
        }),
      }),
      asked.exchange,
    );
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      kept: response.headers.getSetCookie(),
      body: await response.text(),
    };
  }
  return { ask, barred, page, reported, session, store };
}

// Where a page sends the browser by itself, then where its button does.
const goesOnTo = ({ body }: { body: string }) => [
  /<meta http-equiv="refresh" content="0; url=([^"]*)"\/>/.exec(body)?.[1],
  /<a class="button main" href="([^"]*)">/.exec(body)?.[1],
];

// What the page of a request, or of the applications allowed, says that an
// application can do and, under the next title, that it cannot, by the name
// of the list.
const linesOf = (body: string, list: "can" | "cannot") =>
  [...body.matchAll(new RegExp(`<ul class="${list}">(.*?)</ul>`, "g"))].map(
    ([, items = ""]) =>
      [...items.matchAll(/<li>([^<]*)<\/li>/g)].map(([, item]) => item),
  );

const NEVER = [
  "Share or delete a space or a prototype, or make one public: the application can only give you the link to do it yourself.",
  "See who a space or a prototype is shared with.",
];

// The same where no prototype may be public.
const NEVER_WHERE_NONE_IS_PUBLIC = [
  "Share or delete a space or a prototype: the application can only give you the link to do it yourself.",
  "See who a space or a prototype is shared with.",
];

const FRENCH = { accept: "fr-CA,fr;q=0.9,en;q=0.8" };

// Where the files are served for the assets of these tests.
async function versionOf(ask: ReturnType<typeof setup>["ask"]) {
  const { body } = await ask("/");
  const found = /href="\/assets\/([0-9a-f]{16})\/styles\.css"/.exec(body);
  return found?.[1] ?? "";
}

// The sentences of the home page under its first words.
const stepsOf = ({ body }: { body: string }) =>
  [...body.matchAll(/<p class="step [^"]*">([^<]*)<\/p>/g)].map(
    ([, step]) => step,
  );

// What the home page says, then what it draws, hidden from a screen reader.
const drawingOf = ({ body }: { body: string }) =>
  body.split('<div class="scene" aria-hidden="true">');

describe("the home page", () => {
  test("tells who is not signed in what draftbox is and how to sign in, in English unless asked otherwise", async () => {
    const { ask } = setup();

    const home = await ask("/");
    const version = await versionOf(ask);

    expect(home.status).toBe(200);
    expect(home.headers).toMatchObject({
      ...PAGE_HEADERS,
      "content-type": "text/html; charset=UTF-8",
      "cache-control": "no-store",
    });
    expect(home.kept).toEqual([]);
    expect(home.body.startsWith('<!DOCTYPE html><html lang="en"><head>')).toBe(
      true,
    );
    expect(home.body).toContain(
      '<meta name="color-scheme" content="light dark"/>',
    );
    expect(home.body).toContain("<title>Home · draftbox</title>");
    expect(home.body).toContain(
      `<link rel="stylesheet" href="/assets/${version}/styles.css"/>`,
    );
    expect(home.body).toContain(
      `<link rel="icon" type="image/svg+xml" href="/assets/${version}/icon.svg"/>`,
    );
    expect(home.body).toContain(
      '<a class="skip" href="#main">Skip to content</a>',
    );
    expect(home.body).toContain('<a class="logo" href="/">');
    expect(home.body).toContain(
      "<h1>Share website prototypes with the people you choose.</h1>",
    );
    expect(home.body).toContain(
      "<p>Each prototype gets an address of its own, open only to those you invite, unless you decide otherwise.</p>",
    );
    expect(home.body).toContain(
      '<a class="button main" href="/sign-in">Sign in</a>',
    );
    expect(home.body).not.toContain('action="/sign-out"');
    expect(home.body).not.toContain('href="/agents"');
    expect(home.body).not.toContain("You are signed in");
  });

  test("is in French for a browser that prefers it", async () => {
    const { ask } = setup();

    const home = await ask("/", FRENCH);

    expect(home.kept).toEqual([]);
    expect(home.body).toContain('<html lang="fr">');
    expect(home.body).toContain("<title>Accueil · draftbox</title>");
    expect(home.body).toContain(
      '<a class="skip" href="#main">Aller au contenu</a>',
    );
    expect(home.body).toContain(
      "<h1>Partagez des prototypes de sites web avec les personnes de votre choix.</h1>",
    );
    expect(home.body).toContain(
      "<p>Chaque prototype a sa propre adresse, ouverte aux seules personnes que vous invitez, sauf si vous en décidez autrement.</p>",
    );
    expect(home.body).toContain(
      '<a class="button main" href="/sign-in">Se connecter</a>',
    );
  });

  test.each([
    ["en", { accept: "de,en;q=0.5" }],
    ["en", { accept: "de" }],
    ["fr", { accept: "en", cookies: ["__Host-language=fr"] }],
    ["en", { ...FRENCH, cookies: ["__Host-language=en"] }],
    ["fr", { ...FRENCH, cookies: ["__Host-language=de"] }],
  ])("is in %s for a browser that asks %o", async (language, asked) => {
    const { ask } = setup();

    const home = await ask("/", asked);

    expect(home.body).toContain(`<html lang="${language}">`);
  });

  test("has styles of its own, which no other page loads, and no script", async () => {
    const { ask } = setup();
    const version = await versionOf(ask);
    const own = `<link rel="stylesheet" href="/assets/${version}/home.css"/>`;

    const home = await ask("/");

    expect(home.body).toContain(own);
    expect(home.body).not.toContain("<script");
    expect(home.body.match(/<h1/g)).toHaveLength(1);
    expect((await ask("/", { as: owner })).body).not.toContain("home.css");
    expect((await ask("/nowhere")).body).not.toContain("home.css");
  });

  test("tells how a site is published, where it is and whom it opens to, in that order", async () => {
    const { ask } = setup();

    expect(stepsOf(await ask("/"))).toEqual([
      "Publish the folder of a site in a space of yours, or let an AI agent you have allowed do it for you.",
      "The site has an address of its own, the same for every version. It stays closed until you open it to someone.",
      "It opens to the people you invite or, if you wish, to anyone who has its link. An agent can propose to share it, and you are the one who confirms.",
    ]);
    expect(stepsOf(await ask("/", FRENCH))).toEqual([
      "Publiez le dossier d’un site dans un de vos espaces, ou laissez un agent IA que vous avez autorisé le faire pour vous.",
      "Le site a sa propre adresse, la même à chaque version. Il reste fermé tant que vous ne l’ouvrez à personne.",
      "Il s’ouvre aux personnes que vous invitez ou, si vous le voulez, à toute personne qui a son lien. Un agent peut proposer de le partager, et c’est vous qui confirmez.",
    ]);
  });

  test("draws a sheet that folds into a box, last, and for the eye alone", async () => {
    const { ask } = setup();

    const [told = "", scene = ""] = drawingOf(await ask("/"));
    const [, french = ""] = drawingOf(await ask("/", FRENCH));

    expect(told).toContain('<p class="scroll" aria-hidden="true">');
    expect(told).toContain("Scroll to fold the sheet");
    expect(told).toContain(stepsOf({ body: told }).at(-1));
    // Each face has a part of the sheet of its own, and three are seen from
    // the other side too, for b, o and x.
    const faces = scene.split('<div class="face ').slice(1);
    expect(
      faces.map((face) => [
        /^[a-z]+/.exec(face)?.[0],
        /<svg viewBox="(\d+ \d+) 100 100"[^>]*><use/.exec(face)?.[1],
        /<div class="outside"><svg[^>]*><(path|circle) class="print"/.test(
          face,
        ),
      ]),
    ).toEqual([
      ["floor", "200 100", false],
      ["rear", "200 0", false],
      ["wall", "100 100", false],
      ["lid", "0 100", true],
      ["front", "200 200", true],
      ["side", "300 100", true],
    ]);
    expect(scene.match(/class="outside"/g)).toHaveLength(3);
    // An address as the prototypes have, at a domain that is no one's.
    expect(
      [...scene.matchAll(/<text class="address"[^>]*>([^<]*)</g)]
        .map(([, part]) => part)
        .join(""),
    ).toMatch(/^[a-z0-9]{12}\.prototypes\.example$/);
    expect(scene).toContain(">Greenhouse</text>");
    expect(french).toContain(">La serre</text>");
    expect((await ask("/", FRENCH)).body).toContain(
      "Faites défiler pour plier la feuille",
    );
  });

  test("says that a prototype opens to none but those invited where none may be public", async () => {
    const { ask } = setup({ publicLinks: false });

    expect((await ask("/")).body).toContain(
      "<p>Each prototype gets an address of its own, open only to those you invite.</p>",
    );
    expect((await ask("/", FRENCH)).body).toContain(
      "<p>Chaque prototype a sa propre adresse, ouverte aux seules personnes que vous invitez.</p>",
    );
    expect(stepsOf(await ask("/")).at(-1)).toBe(
      "It opens to the people you invite. An agent can propose to share it, and you are the one who confirms.",
    );
    expect(stepsOf(await ask("/", FRENCH)).at(-1)).toBe(
      "Il s’ouvre aux personnes que vous invitez. Un agent peut proposer de le partager, et c’est vous qui confirmez.",
    );
  });

  test("lets who is signed in sign out", async () => {
    const { ask } = setup();

    const english = await ask("/", { as: owner });
    const french = await ask("/", { as: owner, ...FRENCH });

    expect(english.body).toContain(
      '<details class="account"><summary aria-label="Account: owner@example.com"><span class="wide">owner@example.com</span><span class="narrow">Account</span></summary><div class="menu"><p>owner@example.com</p><form method="post" action="/sign-out"><button class="plain" type="submit">Sign out</button></form></div></details></header>',
    );
    expect(english.body).not.toContain('href="/sign-in"');
    expect(french.body).toContain(
      '<summary aria-label="Compte : owner@example.com"><span class="wide">owner@example.com</span><span class="narrow">Compte</span></summary>',
    );
    expect(french.body).toContain(
      '<button class="plain" type="submit">Se déconnecter</button>',
    );
  });
});

describe("the bar", () => {
  const bar = (name: string, spaces: string, applications: string) =>
    `<nav class="sections" aria-label="${name}"><a href="/"${spaces}</a><a href="/agents"${applications}</a></nav>`;
  const HERE = ' aria-current="true">';

  test.each([
    ["the spaces", "/", {}],
    ["a space that is not there", "/spaces/space9xxxxxx", {}],
    [
      "a form of the spaces that is refused",
      "/spaces/new",
      { method: "POST", form: { name: " " } },
    ],
  ])("marks the spaces on the page of %s", async (_page, path, asked) => {
    const { ask } = setup();

    const english = await ask(path, { ...asked, as: owner });
    const french = await ask(path, { ...asked, as: owner, ...FRENCH });

    expect(english.body).toContain(
      bar("Sections of draftbox", `${HERE}Spaces`, ">Applications"),
    );
    expect(french.body).toContain(
      bar("Sections de draftbox", `${HERE}Espaces`, ">Applications"),
    );
  });

  test.each([
    ["the applications", "/agents", {}],
    ["a request that cannot go on", "/agents/requests", {}],
    [
      "an answer to it",
      "/agents/requests/u1",
      { method: "POST", form: { decision: "allow" } },
    ],
  ])("marks the applications on the page of %s", async (_page, path, asked) => {
    const { ask } = setup();

    const page = await ask(path, { ...asked, as: owner });

    expect(page.body).toContain(
      bar("Sections of draftbox", ">Spaces", `${HERE}Applications`),
    );
  });

  test("marks neither on a page of neither, and leads nowhere for who is not signed in", async () => {
    const { ask } = setup();

    const page = await ask("/nowhere", { as: owner });
    const signedOut = await ask("/nowhere");

    expect(page.body).toContain(
      bar("Sections of draftbox", ">Spaces", ">Applications"),
    );
    expect(signedOut.body).not.toContain("<nav");
    expect(signedOut.body).not.toContain("<details");
  });
});

const NEW_SPACE = {
  en: '<main id="main"><a class="back" href="/">All spaces</a><div class="top"><h1>Create a space</h1></div><form class="field" method="post" action="/spaces/new"><label for="name">Name</label><input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off"/><button class="button main" type="submit">Create the space</button></form></main>',
  fr: '<main id="main"><a class="back" href="/">Tous les espaces</a><div class="top"><h1>Créer un espace</h1></div><form class="field" method="post" action="/spaces/new"><label for="name">Nom</label><input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off"/><button class="button main" type="submit">Créer l’espace</button></form></main>',
};

// How many buttons of a page are filled: one at most tells what the page is
// most come to for.
const filled = ({ body }: { body: string }) =>
  body.split('class="button main"').length - 1;

const html = unwrap(
  parseManifest([{ path: "index.html", hash: "0".repeat(64), size: 1 }]),
);

// Publishes as many versions of a prototype, one a day, the last on a day
// of April.
async function publishUntil(
  store: ReturnType<typeof inMemoryStore>,
  id: string,
  versions: number,
  lastDay: number,
) {
  const prototypeId = unwrap(parsePrototypeId(id));
  for (let number = 1; number <= versions; number += 1) {
    const day = lastDay - versions + number;
    await publishIn(store, prototypeId, () => ({
      prototypeId,
      number,
      files: html,
      createdAt: new Date(Date.UTC(2026, 3, day, 23, 30)),
      client: undefined,
    }));
  }
}

describe("the spaces of who is signed in", () => {
  test("are none at first, and the page says so to who may create one, and leads there", async () => {
    const { ask } = setup();

    const english = await ask("/", { as: owner });
    const french = await ask("/", { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.body).toContain("<title>Spaces · draftbox</title>");
    expect(english.body).toContain(
      '<main id="main"><div class="top"><h1>Spaces</h1><a class="button main" href="/spaces/new">Create a space</a></div><section><h2 class="unseen">My spaces</h2><p class="none">You have no space yet.</p></section></main>',
    );
    expect(french.body).toContain("<title>Espaces · draftbox</title>");
    expect(french.body).toContain(
      '<main id="main"><div class="top"><h1>Espaces</h1><a class="button main" href="/spaces/new">Créer un espace</a></div><section><h2 class="unseen">Mes espaces</h2><p class="none">Vous n’avez pas encore d’espace.</p></section></main>',
    );
  });

  test("are listed once created, the one where something was published last first, each with how many prototypes it has and the day of the last publication in it", async () => {
    const { ask, store } = setup();
    const create = (name: string) =>
      ask("/spaces/new", { method: "POST", as: owner, form: { name } });
    const add = (space: string) =>
      ask(`/spaces/${space}/prototypes/new`, {
        method: "POST",
        as: owner,
        form: { label: "Hero" },
      });

    const first = await create("  Tom & <Jerry>  ");
    await create("Two");
    await create("Three");
    await create("Four");
    await add("space2xxxxxx");
    await add("space3xxxxxx");
    await add("space3xxxxxx");
    await add("space4xxxxxx");
    await add("space4xxxxxx");
    await publishUntil(store, "proto1xxxxxx", 1, 2);
    await publishUntil(store, "proto2xxxxxx", 3, 9);
    await publishUntil(store, "proto3xxxxxx", 1, 4);
    const english = await ask("/", { as: owner });
    const french = await ask("/", { as: owner, ...FRENCH });

    expect(first.status).toBe(303);
    expect(first.headers).toMatchObject({ location: "/spaces/space1xxxxxx" });
    expect(first.body).toBe("");
    expect(english.body).toContain(
      '<ul class="list"><li><a href="/spaces/space3xxxxxx">Three</a><span class="holds">2 prototypes</span><time datetime="2026-04-09T23:30:00.000Z"><span>Published on </span>April 9, 2026</time></li><li><a href="/spaces/space2xxxxxx">Two</a><span class="holds">1 prototype</span><time datetime="2026-04-02T23:30:00.000Z"><span>Published on </span>April 2, 2026</time></li><li><a href="/spaces/space4xxxxxx">Four</a><span class="holds">2 prototypes, nothing published</span></li><li><a href="/spaces/space1xxxxxx">Tom &amp; &lt;Jerry&gt;</a><span class="holds">Empty</span></li></ul></section></main>',
    );
    expect(english.body).not.toContain("You have no space yet.");
    expect(french.body).toContain(
      '<span class="holds">2 prototypes, rien de publié</span>',
    );
    expect(french.body).toContain(
      '<span class="holds">1 prototype</span><time datetime="2026-04-02T23:30:00.000Z"><span>Publié le </span>2 avril 2026</time></li>',
    );
    expect(french.body).toContain('<span class="holds">Vide</span>');
  });

  test("are listed apart when they are someone else's and were shared, in both languages", async () => {
    const { ask, share } = await withSpace();
    await share();
    await ask("/spaces/new", {
      method: "POST",
      as: another,
      form: { name: "Mine" },
    });
    await share(another);

    const english = await ask("/", { as: outsider });
    const french = await ask("/", { as: outsider, ...FRENCH });
    const both = await ask("/", { as: another });
    const theirs = await ask("/", { as: owner });

    expect(english.body).toContain(
      '<main id="main"><div class="top"><h1>Spaces</h1></div><section><h2>Shared with me</h2><ul class="list"><li><a href="/spaces/space1xxxxxx">Clients</a><span class="holds">Empty</span></li></ul></section></main>',
    );
    expect(french.body).toContain(
      '<section><h2>Partagés avec moi</h2><ul class="list"><li><a href="/spaces/space1xxxxxx">Clients</a>',
    );
    // Each under its title, once there are two lists to tell apart.
    expect(both.body).toContain(
      '<section><h2>My spaces</h2><ul class="list"><li><a href="/spaces/space2xxxxxx">Mine</a><span class="holds">Empty</span></li></ul></section><section><h2>Shared with me</h2><ul class="list"><li><a href="/spaces/space1xxxxxx">',
    );
    expect(theirs.body).not.toContain("Shared with me");
  });

  test("tell who was let into one prototype of a space about that one alone, and never by whom", async () => {
    const { ask, add, shareOne, store } = await withSpace();
    await add("Hero");
    await add("Pricing");
    await add("Secret");
    await publishUntil(store, "proto1xxxxxx", 2, 3);
    await publishUntil(store, "proto3xxxxxx", 1, 20);
    await shareOne("proto1xxxxxx", outsider);
    await shareOne("proto2xxxxxx", another);

    const published = await ask("/", { as: outsider });
    const unpublished = await ask("/", { as: another });

    expect(published.body).toContain(
      '<a href="/spaces/space1xxxxxx">Clients</a><span class="holds">1 prototype</span><time datetime="2026-04-03T23:30:00.000Z"><span>Published on </span>April 3, 2026</time></li></ul>',
    );
    expect(unpublished.body).toContain(
      '<a href="/spaces/space1xxxxxx">Clients</a><span class="holds">1 prototype, nothing published</span></li></ul>',
    );
    for (const { body } of [published, unpublished]) {
      expect(body).not.toContain(owner);
    }
  });

  test("are not said to be none yet to who may not create any: the page says what to do, under which address", async () => {
    const { ask } = setup();

    const english = await ask("/", { as: outsider });
    const french = await ask("/", { as: outsider, ...FRENCH });

    expect(english.body).toContain(
      '<main id="main"><div class="top"><h1>Spaces</h1></div><section><p>Nothing is shared with outsider@example.com.</p><p>If you were sent a link, ask the person who sent it which e-mail address they gave access to.</p></section></main>',
    );
    expect(french.body).toContain(
      '<main id="main"><div class="top"><h1>Espaces</h1></div><section><p>Rien n’est partagé avec outsider@example.com.</p><p>Si vous avez reçu un lien, demandez à la personne qui l’a envoyé à quelle adresse e-mail elle a donné accès.</p></section></main>',
    );
  });

  test("are listed for who may create none any more, with no way to", async () => {
    const { ask } = await withSpace({
      canCreateSpace: { execute: () => false },
    });
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Two" },
    });

    const home = await ask("/", { as: owner });

    expect(home.body).toContain(
      '<div class="top"><h1>Spaces</h1></div><section><h2 class="unseen">My spaces</h2><ul class="list"><li><a href="/spaces/space2xxxxxx">Two</a><span class="holds">Empty</span></li><li><a href="/spaces/space1xxxxxx">Clients</a><span class="holds">Empty</span></li></ul></section></main>',
    );
  });

  test("are created from a page of its own", async () => {
    const { ask } = setup();

    const english = await ask("/spaces/new", { as: owner });
    const french = await ask("/spaces/new", { as: owner, ...FRENCH });
    const unsigned = await ask("/spaces/new");

    expect(english.status).toBe(200);
    expect(english.body).toContain("<title>Create a space · draftbox</title>");
    expect(english.body).toContain(NEW_SPACE.en);
    expect(french.body).toContain("<title>Créer un espace · draftbox</title>");
    expect(french.body).toContain(NEW_SPACE.fr);
    expect(unsigned.status).toBe(303);
    expect(unsigned.headers).toMatchObject({
      location: "/sign-in?return=%2Fspaces%2Fnew",
    });
  });

  test("cannot be created by who may not, who is shown no form for it", async () => {
    const { ask } = setup();
    const sent = { method: "POST", as: outsider, form: { name: "Mine" } };

    const english = [
      await ask("/spaces/new", { as: outsider }),
      await ask("/spaces/new", sent),
    ];
    const french = await ask("/spaces/new", { ...sent, ...FRENCH });
    const after = await ask("/", { as: outsider });

    for (const refused of english) {
      expect(refused.status).toBe(403);
      expect(refused.body).toContain("<h1>Request refused</h1>");
      expect(refused.body).toContain("<p>You may not create spaces here.</p>");
      expect(refused.body).not.toContain('name="name"');
    }
    expect(french.status).toBe(403);
    expect(french.body).toContain("<h1>Demande refusée</h1>");
    expect(french.body).toContain(
      "<p>Vous ne pouvez pas créer d’espace ici.</p>",
    );
    expect(after.body).not.toContain("Mine");
  });

  test("are not created with a name that is not one: the page of the form says what to enter, and keeps what was sent", async () => {
    const { ask } = setup();
    // A tabulation is no character of a name.
    const name = 'a\t"b"';
    const refused = { method: "POST", as: owner, form: { name } };

    const english = await ask("/spaces/new", refused);
    const french = await ask("/spaces/new", { ...refused, ...FRENCH });
    const long = await ask("/spaces/new", {
      ...refused,
      form: { name: "x".repeat(101) },
    });
    const after = await ask("/", { as: owner });

    expect(english.status).toBe(422);
    expect(english.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(english.body).toContain(
      "<title>Error: Create a space · draftbox</title>",
    );
    expect(english.body).toContain(
      '<main id="main"><section class="problem" aria-labelledby="problem" tabIndex="-1" autoFocus=""><h2 id="problem">There is a problem</h2><a id="refusal" href="#name">Enter a name of 1 to 100 characters, at least one of them visible, without control characters such as tabs or line breaks.</a></section><a class="back" href="/">All spaces</a><div class="top"><h1>Create a space</h1></div>',
    );
    expect(english.body).toContain(
      '<input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off" value="a\t&quot;b&quot;" aria-invalid="true" aria-describedby="refusal"/>',
    );
    // A change of preference comes back to a page, not to the form.
    expect(english.body).toContain(
      '<input type="hidden" name="return" value="/"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      "<title>Erreur : Créer un espace · draftbox</title>",
    );
    expect(french.body).toContain(
      '<h2 id="problem">Il y a un problème</h2><a id="refusal" href="#name">Saisissez un nom de 1 à 100 caractères, dont au moins un visible, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.</a>',
    );
    expect(long.status).toBe(422);
    expect(long.body).toContain("Enter a name of 1 to 100 characters");
    expect(after.body).toContain("You have no space yet.");
  });

  test.each(["", "   ", "\u200b"])(
    "are not created with a name that shows nothing, %j: the page asks for one, and no more",
    async (name) => {
      const { ask } = setup();
      const refused = { method: "POST", as: owner, form: { name } };

      const english = await ask("/spaces/new", refused);
      const french = await ask("/spaces/new", { ...refused, ...FRENCH });

      expect(english.status).toBe(422);
      expect(english.body).toContain(
        '<a id="refusal" href="#name">Enter a name for the space.</a>',
      );
      expect(english.body).toContain('aria-invalid="true"');
      expect(french.body).toContain(
        '<a id="refusal" href="#name">Saisissez un nom pour l’espace.</a>',
      );
    },
  );

  test.each([
    {
      error: "too-many-spaces",
      status: 409,
      en: "You already own 50 spaces, the most one may.",
      fr: "Vous possédez déjà 50 espaces, le maximum autorisé.",
    },
    {
      error: "slug-taken",
      status: 503,
      en: "The space could not be created. Try again.",
      fr: "L’espace n’a pas pu être créé. Réessayez.",
    },
  ] as const)(
    "are not created on $error: the page says why, and the name is not said to be wrong",
    async ({ error, status, en, fr }) => {
      const { ask } = setup({
        createSpace: { execute: async () => ({ ok: false, error }) },
      });
      const refused = { method: "POST", as: owner, form: { name: "Mine" } };

      const english = await ask("/spaces/new", refused);
      const french = await ask("/spaces/new", { ...refused, ...FRENCH });

      expect(english.status).toBe(status);
      expect(english.body).toContain(`<a id="refusal" href="#name">${en}</a>`);
      expect(english.body).toContain(
        '<input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off" value="Mine" aria-describedby="refusal"/>',
      );
      expect(french.status).toBe(status);
      expect(french.body).toContain(`<a id="refusal" href="#name">${fr}</a>`);
    },
  );

  test("are not created by who is not signed in, who is sent to sign in", async () => {
    const { ask } = setup();

    const asked = await ask("/spaces/new", {
      method: "POST",
      form: { name: "Mine" },
    });

    expect(asked.status).toBe(200);
    // Back to the page of the form.
    const signIn = "/sign-in?return=%2Fspaces%2Fnew";
    expect(goesOnTo(asked)).toEqual([signIn, signIn]);
  });

  test("are not created by a form that has no name", async () => {
    const { ask } = setup();

    const asked = await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { label: "Mine" },
    });
    const after = await ask("/", { as: owner });

    expect(asked.status).toBe(400);
    expect(asked.body).toBe("");
    expect(after.body).toContain("You have no space yet.");
  });
});

const SPACE = "/spaces/space1xxxxxx";
// What the owner of the space goes from one of its pages to another by.
const TABS = {
  en: `<nav class="tabs" aria-label="Sections of the space"><a href="${SPACE}" aria-current="page">Prototypes</a><a href="${SPACE}/access">Access</a><a href="${SPACE}/settings">Settings</a></nav>`,
  fr: `<nav class="tabs" aria-label="Sections de l’espace"><a href="${SPACE}" aria-current="page">Prototypes</a><a href="${SPACE}/access">Accès</a><a href="${SPACE}/settings">Réglages</a></nav>`,
};
const NEW_PROTOTYPE = `${SPACE}/prototypes/new`;
const ADD = {
  en: `<main id="main"><a class="back" href="${SPACE}">Clients</a><div class="top"><h1>Add a prototype</h1></div><form class="field" method="post" action="${NEW_PROTOTYPE}"><label for="label">Name</label><input id="label" name="label" type="text" required="" maxlength="100" autocomplete="off"/><button class="button main" type="submit">Add the prototype</button></form></main>`,
  fr: `<main id="main"><a class="back" href="${SPACE}">Clients</a><div class="top"><h1>Ajouter un prototype</h1></div><form class="field" method="post" action="${NEW_PROTOTYPE}"><label for="label">Nom</label><input id="label" name="label" type="text" required="" maxlength="100" autocomplete="off"/><button class="button main" type="submit">Ajouter le prototype</button></form></main>`,
};

// A setup where the owner has one space, Clients, at SPACE.
async function withSpace(overrides: Parameters<typeof setup>[0] = {}) {
  const made = setup(overrides);
  await made.ask("/spaces/new", {
    method: "POST",
    as: owner,
    form: { name: "Clients" },
  });
  const add = (label: string, as = owner) =>
    made.ask(NEW_PROTOTYPE, { method: "POST", as, form: { label } });
  const letIn = (email: string, target: AccessTarget) =>
    made.store.access.update(unwrap(parseSpaceSlug("space1xxxxxx")), (now) =>
      grant(now, unwrap(parseEmail(owner)), unwrap(parseEmail(email)), target),
    );
  const share = (email = outsider) => letIn(email, { scope: "space" });
  const shareOne = (id: string, email: string) =>
    letIn(email, {
      scope: "prototype",
      prototypeId: unwrap(parsePrototypeId(id)),
    });
  return { ...made, add, share, shareOne };
}

describe("the page of a space", () => {
  test("shows its owner that it has no prototype yet, and leads to where one is added", async () => {
    const { ask } = await withSpace();

    const english = await ask(SPACE, { as: owner });
    const french = await ask(SPACE, { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.body).toContain("<title>Clients · draftbox</title>");
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="/">All spaces</a><div class="top"><h1>Clients</h1><a class="button main" href="${NEW_PROTOTYPE}">Add a prototype</a></div>${TABS.en}<section><h2 class="unseen">Prototypes</h2><p class="none">This space has no prototype yet.</p></section></main>`,
    );
    expect(english.body).toContain(
      `<input type="hidden" name="return" value="${SPACE}"/>`,
    );
    expect(french.body).toContain("<title>Clients · draftbox</title>");
    expect(french.body).toContain(
      `<main id="main"><a class="back" href="/">Tous les espaces</a><div class="top"><h1>Clients</h1><a class="button main" href="${NEW_PROTOTYPE}">Ajouter un prototype</a></div>${TABS.fr}<section><h2 class="unseen">Prototypes</h2><p class="none">Cet espace n’a pas encore de prototype.</p></section></main>`,
    );
  });

  test("has a page that adds a prototype, for its owner alone", async () => {
    const { ask, share } = await withSpace();
    await share();

    const english = await ask(NEW_PROTOTYPE, { as: owner });
    const french = await ask(NEW_PROTOTYPE, { as: owner, ...FRENCH });
    const unsigned = await ask(NEW_PROTOTYPE);
    const hidden = [
      await ask(NEW_PROTOTYPE, { as: outsider }),
      await ask("/spaces/space9xxxxxx/prototypes/new", { as: owner }),
      await ask("/spaces/Clients/prototypes/new", { as: owner }),
    ];

    expect(english.status).toBe(200);
    expect(english.body).toContain("<title>Add a prototype · draftbox</title>");
    expect(english.body).toContain(ADD.en);
    expect(french.body).toContain(
      "<title>Ajouter un prototype · draftbox</title>",
    );
    expect(french.body).toContain(ADD.fr);
    expect(unsigned.status).toBe(303);
    expect(unsigned.headers).toMatchObject({
      location: `/sign-in?return=${encodeURIComponent(NEW_PROTOTYPE)}`,
    });
    for (const answered of hidden) {
      expect(answered.status).toBe(404);
      expect(answered.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("leads its owner to the page of the prototype they add, and lists it, what was published last first, with its latest version or none", async () => {
    const { ask, add, store } = await withSpace();

    const first = await add("  Hero & <more>  ");
    await add("Pricing");
    await publishUntil(store, "proto1xxxxxx", 7, 9);
    const english = await ask(SPACE, { as: owner });
    const french = await ask(SPACE, { as: owner, ...FRENCH });

    expect(first.status).toBe(303);
    expect(first.headers).toMatchObject({
      location: `${SPACE}/prototypes/proto1xxxxxx`,
    });
    expect(first.body).toBe("");
    expect(english.body).toContain(
      `<section><h2 class="unseen">Prototypes</h2><ul class="list"><li><a href="${SPACE}/prototypes/proto1xxxxxx">Hero &amp; &lt;more&gt;</a><span class="holds">Version 7</span><time datetime="2026-04-09T23:30:00.000Z"><span>Published on </span>April 9, 2026</time></li><li><a href="${SPACE}/prototypes/proto2xxxxxx">Pricing</a><span class="holds">Nothing published</span></li></ul></section></main>`,
    );
    expect(french.body).toContain(
      '<span class="holds">Version 7</span><time datetime="2026-04-09T23:30:00.000Z"><span>Publié le </span>9 avril 2026</time></li>',
    );
    expect(french.body).toContain('<span class="holds">Rien de publié</span>');
  });

  test("shows someone it was shared with its prototypes, each a link to its site once something is published there, and no way to add one", async () => {
    const { ask, add, share, store } = await withSpace();
    await add("Hero");
    await add("Pricing");
    await publishUntil(store, "proto1xxxxxx", 2, 9);
    await share();

    const seen = await ask(SPACE, { as: outsider });
    const tried = await add("Mine", outsider);
    const after = await ask(SPACE, { as: owner });

    expect(seen.status).toBe(200);
    expect(seen.body).toContain(
      '<div class="top"><h1>Clients</h1></div><section><h2>Prototypes</h2><ul class="list"><li><a href="https://proto1xxxxxx.prototypes.example/">Hero</a><span class="holds">Version 2</span><time datetime="2026-04-09T23:30:00.000Z"><span>Published on </span>April 9, 2026</time></li><li><strong>Pricing</strong><span class="holds">Nothing published</span></li></ul></section></main>',
    );
    expect(seen.body).not.toContain("proto2xxxxxx");
    expect(tried.status).toBe(404);
    expect(tried.body).toContain("<h1>Page not found</h1>");
    expect(after.body).not.toContain("Mine");
  });

  test("is not found by someone who sees nothing of it, nor at an address that is not one of a space", async () => {
    const { ask, add } = await withSpace();
    await add("Hero");

    const hidden = await ask(SPACE, { as: outsider });
    const missing = await ask("/spaces/space9xxxxxx", { as: owner });
    const malformed = await ask("/spaces/Clients", { as: owner });
    const added = await ask("/spaces/Clients/prototypes/new", {
      method: "POST",
      as: owner,
      form: { label: "Hero" },
    });
    // Whatever is sent there.
    const empty = await ask("/spaces/Clients/prototypes/new", {
      method: "POST",
      as: owner,
      form: {},
    });

    // Whoever asks, signed in or not.
    const unsigned = await ask("/spaces/Clients");
    const unsignedAdded = await ask("/spaces/Clients/prototypes/new", {
      method: "POST",
      form: { label: "Hero" },
    });

    for (const answered of [
      hidden,
      missing,
      malformed,
      added,
      empty,
      unsigned,
      unsignedAdded,
    ]) {
      expect(answered.status).toBe(404);
      expect(answered.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("sends who is not signed in to sign in and come back, and adds nothing for them", async () => {
    const { ask } = await withSpace();

    const seen = await ask(`${SPACE}?tab=1`);
    const tried = await ask(NEW_PROTOTYPE, {
      method: "POST",
      form: { label: "Hero" },
    });
    const after = await ask(SPACE, { as: owner });

    expect(seen.status).toBe(303);
    expect(seen.headers).toMatchObject({
      location: "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%3Ftab%3D1",
    });
    // Back to the page of the form.
    const signIn = `/sign-in?return=${encodeURIComponent(NEW_PROTOTYPE)}`;
    expect(tried.status).toBe(200);
    expect(goesOnTo(tried)).toEqual([signIn, signIn]);
    expect(after.body).toContain("This space has no prototype yet.");
  });

  test("adds no prototype under a label that is not one: it says what to enter, and keeps what was sent", async () => {
    const { ask } = await withSpace();
    // A tabulation is no character of a label.
    const refused = { method: "POST", as: owner, form: { label: 'a\t"b"' } };

    const english = await ask(NEW_PROTOTYPE, refused);
    const french = await ask(NEW_PROTOTYPE, { ...refused, ...FRENCH });
    const after = await ask(SPACE, { as: owner });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      "<title>Error: Add a prototype · draftbox</title>",
    );
    expect(english.body).toContain(
      '<main id="main"><section class="problem" aria-labelledby="problem" tabIndex="-1" autoFocus=""><h2 id="problem">There is a problem</h2><a id="refusal" href="#label">Enter a name of 1 to 100 characters, at least one of them visible, without control characters such as tabs or line breaks.</a></section><a class="back" href="/spaces/space1xxxxxx">Clients</a><div class="top"><h1>Add a prototype</h1></div>',
    );
    expect(english.body).toContain(
      '<input id="label" name="label" type="text" required="" maxlength="100" autocomplete="off" value="a\t&quot;b&quot;" aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(english.body).toContain(
      '<input type="hidden" name="return" value="/"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      "<title>Erreur : Ajouter un prototype · draftbox</title>",
    );
    expect(french.body).toContain(
      '<a id="refusal" href="#label">Saisissez un nom de 1 à 100 caractères, dont au moins un visible, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.</a>',
    );
    expect(after.body).toContain("This space has no prototype yet.");
  });

  test.each(["", "   ", "\u200b"])(
    "adds no prototype under a label that shows nothing, %j: it asks for one, and no more",
    async (label) => {
      const { ask } = await withSpace();
      const refused = { method: "POST", as: owner, form: { label } };

      const english = await ask(NEW_PROTOTYPE, refused);
      const french = await ask(NEW_PROTOTYPE, { ...refused, ...FRENCH });

      expect(english.status).toBe(422);
      expect(english.body).toContain(
        '<a id="refusal" href="#label">Enter a name for the prototype.</a>',
      );
      expect(english.body).toContain('aria-invalid="true"');
      expect(french.body).toContain(
        '<a id="refusal" href="#label">Saisissez un nom pour le prototype.</a>',
      );
    },
  );

  test("fills one button at most, and so do the pages before it and after it", async () => {
    const { ask, add, share } = await withSpace();
    await add("Hero");
    await share();

    const owned = ["/", "/spaces/new", SPACE, NEW_PROTOTYPE];
    for (const path of owned) {
      expect(filled(await ask(path, { as: owner })), path).toBe(1);
    }
    for (const path of ["/", SPACE]) {
      expect(filled(await ask(path, { as: outsider })), path).toBe(0);
    }
    const refused = { method: "POST", as: owner };
    for (const [path, field] of [
      ["/spaces/new", "name"],
      [NEW_PROTOTYPE, "label"],
    ] as const) {
      const again = await ask(path, { ...refused, form: { [field]: " " } });
      expect(filled(again), path).toBe(1);
    }
  });

  test.each([
    {
      error: "too-many-prototypes",
      status: 409,
      en: "This space already holds 100 prototypes, the most one may.",
      fr: "Cet espace contient déjà 100 prototypes, le maximum autorisé.",
    },
    {
      error: "prototype-id-taken",
      status: 503,
      en: "The prototype could not be added. Try again.",
      fr: "Le prototype n’a pas pu être ajouté. Réessayez.",
    },
  ] as const)(
    "adds no prototype on $error: it says why, and the label is not said to be wrong",
    async ({ error, status, en, fr }) => {
      const { ask } = await withSpace({
        createPrototype: { execute: async () => ({ ok: false, error }) },
      });
      const refused = { method: "POST", as: owner, form: { label: "Hero" } };

      const english = await ask(NEW_PROTOTYPE, refused);
      const french = await ask(NEW_PROTOTYPE, {
        ...refused,
        ...FRENCH,
      });

      expect(english.status).toBe(status);
      expect(english.body).toContain(`<a id="refusal" href="#label">${en}</a>`);
      expect(english.body).toContain(
        '<input id="label" name="label" type="text" required="" maxlength="100" autocomplete="off" value="Hero" aria-describedby="refusal"/>',
      );
      expect(french.status).toBe(status);
      expect(french.body).toContain(`<a id="refusal" href="#label">${fr}</a>`);
    },
  );

  test("adds no prototype from a form that has no label", async () => {
    const { ask } = await withSpace();

    const asked = await ask(NEW_PROTOTYPE, {
      method: "POST",
      as: owner,
      form: { name: "Hero" },
    });
    const after = await ask(SPACE, { as: owner });

    expect(asked.status).toBe(400);
    expect(asked.body).toBe("");
    expect(after.body).toContain("This space has no prototype yet.");
  });
});

// The picture of a prototype of the space, on a page.
const picture = (id: string) =>
  `<img src="${SPACE}/prototypes/${id}/preview" alt="" loading="lazy" decoding="async"/>`;
const aDay = (day: string, words: string) =>
  `<time datetime="2026-04-0${day}T23:30:00.000Z"><span class="unseen">Published on </span>${words}</time>`;

// A setup where the space has five prototypes: one with no version, two
// pictured, and two whose latest version is not, one of them since it was
// published again.
async function withPictures() {
  const made = await withSpace();
  for (const label of ["None", "First", "Second", "Plain", "Again"]) {
    await made.add(label);
  }
  await publishUntil(made.store, "proto2xxxxxx", 1, 9);
  await publishUntil(made.store, "proto3xxxxxx", 3, 8);
  await publishUntil(made.store, "proto4xxxxxx", 1, 7);
  await publishUntil(made.store, "proto5xxxxxx", 1, 5);
  const keep = (id: string, number: number) =>
    made.store.previews.keep(
      unwrap(parsePrototypeId(id)),
      number,
      pictureOf(number),
    );
  await keep("proto2xxxxxx", 1);
  await keep("proto3xxxxxx", 3);
  await keep("proto5xxxxxx", 1);
  await publishUntil(made.store, "proto5xxxxxx", 2, 6);
  return { ...made, keep };
}

describe("the pictures of prototypes, on the pages", () => {
  test("make a card of each prototype of a space: one with its picture, a plain one without, also when its picture is of an older version, and one that says that nothing is published", async () => {
    const { ask } = await withPictures();

    const { body } = await ask(SPACE, { as: owner });

    const named = (id: string, name: string) =>
      `<a href="${SPACE}/prototypes/${id}">${name}</a>`;
    expect(body).toContain(
      `<ul class="cards"><li>${named("proto2xxxxxx", "First")}<span class="picture">${picture("proto2xxxxxx")}</span><span class="holds">Version 1</span>${aDay("9", "April 9, 2026")}</li><li>${named("proto3xxxxxx", "Second")}<span class="picture">${picture("proto3xxxxxx")}</span><span class="holds">Version 3</span>${aDay("8", "April 8, 2026")}</li><li>${named("proto4xxxxxx", "Plain")}<span class="picture"></span><span class="holds">Version 1</span>${aDay("7", "April 7, 2026")}</li><li>${named("proto5xxxxxx", "Again")}<span class="picture"></span><span class="holds">Version 2</span>${aDay("6", "April 6, 2026")}</li><li>${named("proto1xxxxxx", "None")}<span class="picture"></span><span class="holds">Nothing published</span></li></ul>`,
    );
  });

  test("make a card of each space, with those of its prototypes published last, and of all the spaces of the page", async () => {
    const { ask, share } = await withPictures();
    await ask("/spaces/new", {
      method: "POST",
      as: another,
      form: { name: "Mine" },
    });
    await share(another);

    const { body } = await ask("/", { as: another });

    expect(body).toContain(
      `<h2>My spaces</h2><ul class="cards"><li><a href="/spaces/space2xxxxxx">Mine</a><span class="picture"></span><span class="holds">Empty</span></li></ul></section><section><h2>Shared with me</h2><ul class="cards"><li><a href="${SPACE}">Clients</a><span class="picture">${picture("proto2xxxxxx")}${picture("proto3xxxxxx")}</span><span class="holds">5 prototypes</span>${aDay("9", "April 9, 2026")}</li></ul>`,
    );
  });

  test("show who was let into one prototype that one alone, and a row when it has none", async () => {
    const { ask, shareOne } = await withPictures();
    await shareOne("proto3xxxxxx", outsider);
    await shareOne("proto4xxxxxx", another);

    const pictured = await ask("/", { as: outsider });
    const plain = await ask("/", { as: another });

    expect(pictured.body).toContain(
      `<span class="picture">${picture("proto3xxxxxx")}</span>`,
    );
    expect(pictured.body).not.toContain("proto2xxxxxx");
    expect(plain.body).toContain('<ul class="list"><li>');
    expect(plain.body).not.toContain("<img");
    expect(plain.body).not.toContain('class="picture"');
  });
});

describe("the address of a picture", () => {
  const PREVIEW = `${SPACE}/prototypes/proto3xxxxxx/preview`;
  const HEADERS = {
    ...APPLICATION_HEADERS,
    "cache-control": "private, no-cache",
  };
  type Made = Pick<ReturnType<typeof setup>, "page" | "session">;
  async function get(
    { page, session }: Made,
    path: string,
    as?: string,
    headers: Record<string, string> = {},
  ) {
    const cookie = as === undefined ? {} : { cookie: await session.cookie(as) };
    const response = await page(
      new Request(`${ORIGIN}${path}`, { headers: { ...cookie, ...headers } }),
    );
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      bytes: new Uint8Array(await response.arrayBuffer()),
    };
  }

  test("answers who may view the prototype with the picture, for them alone to keep and to ask again each time", async () => {
    const made = await withPictures();
    await made.shareOne("proto3xxxxxx", outsider);

    for (const someone of [owner, outsider]) {
      const answer = await get(made, PREVIEW, someone);

      expect(answer.status).toBe(200);
      expect(answer.bytes).toEqual(new Uint8Array(pictureOf(3)));
      expect(answer.headers).toEqual({
        ...HEADERS,
        "content-type": "image/webp",
        etag: '"3"',
      });
    }
  });

  test("answers a browser that has the picture that it did not change, without reading it, and only who may view it", async () => {
    let read = 0;
    const made = setup({
      showPreview: {
        execute: async ({ viewer }) =>
          viewer === owner
            ? {
                number: 7,
                async picture() {
                  read += 1;
                  return pictureOf(7);
                },
              }
            : undefined,
      },
    });
    const known = { "if-none-match": '"7"' };

    const same = await get(made, PREVIEW, owner, known);
    const readOfSame = read;
    const older = await get(made, PREVIEW, owner, { "if-none-match": '"6"' });
    const refused = await get(made, PREVIEW, outsider, known);

    expect(same).toEqual({
      status: 304,
      headers: { ...HEADERS, etag: '"7"' },
      bytes: new Uint8Array(),
    });
    expect(readOfSame).toBe(0);
    expect(older.status).toBe(200);
    expect(read).toBe(1);
    expect(refused.status).toBe(404);
  });

  test("answers every refusal the same, with nothing: nobody signed in, no right, no prototype, no picture, one of an older version, or another space", async () => {
    const made = await withPictures();
    await made.shareOne("proto3xxxxxx", outsider);
    await made.ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Another" },
    });
    const at = (id: string) => `${SPACE}/prototypes/${id}/preview`;

    for (const [path, as] of [
      [PREVIEW, undefined],
      [PREVIEW, another],
      [at("proto2xxxxxx"), outsider],
      [at("proto9xxxxxx"), owner],
      [at("proto1xxxxxx"), owner],
      [at("proto4xxxxxx"), owner],
      [at("proto5xxxxxx"), owner],
      [at("PROTO"), owner],
      ["/spaces/space2xxxxxx/prototypes/proto3xxxxxx/preview", owner],
      ["/spaces/Clients/prototypes/proto3xxxxxx/preview", owner],
    ] as const) {
      expect(await get(made, path, as), `${path} ${as}`).toEqual({
        status: 404,
        headers: HEADERS,
        bytes: new Uint8Array(),
      });
    }
    expect(made.reported).toEqual([]);
  });

  test("answers nothing for a picture that is gone by the time it is read", async () => {
    const made = setup({
      showPreview: {
        execute: async () => ({ number: 7, picture: async () => undefined }),
      },
    });

    expect(await get(made, PREVIEW, owner)).toEqual({
      status: 404,
      headers: HEADERS,
      bytes: new Uint8Array(),
    });
  });

  test("answers an error with nothing, and tells of it", async () => {
    const failure = new Error("the database is gone");
    const made = setup({
      showPreview: {
        execute: async () => {
          throw failure;
        },
      },
    });

    const answer = await get(made, PREVIEW, owner);

    expect(answer.status).toBe(500);
    expect(answer.headers).toEqual(HEADERS);
    expect(answer.bytes).toEqual(new Uint8Array());
    expect(made.reported).toEqual([failure]);
  });
});

const PROTOTYPE = `${SPACE}/prototypes/proto1xxxxxx`;
const DELETION = `${PROTOTYPE}/deletion`;

const first = unwrap(parsePrototypeId("proto1xxxxxx"));
// A setup where the space has a prototype, Hero & <more>, at PROTOTYPE.
async function withPrototype(overrides: Parameters<typeof withSpace>[0] = {}) {
  const made = await withSpace(overrides);
  await made.add("Hero & <more>");
  // Publishes a version of the prototype for each list of the sizes of
  // its files, the first the oldest, on a day of April each.
  const publish = async (...versions: readonly number[][]) => {
    for (const [index, sizes] of versions.entries()) {
      const files = unwrap(
        parseManifest(
          sizes.map((size, file) => ({
            path: file === 0 ? "index.html" : `${file}.css`,
            hash: String(file).repeat(64),
            size,
          })),
        ),
      );
      await publishIn(made.store, first, () => ({
        prototypeId: first,
        number: index + 1,
        files,
        createdAt: new Date(Date.UTC(2026, 3, index + 1, 12)),
        client: undefined,
      }));
    }
  };
  const shareWith = (email: string) =>
    made.store.access.update(unwrap(parseSpaceSlug("space1xxxxxx")), (now) =>
      grant(now, unwrap(parseEmail(owner)), unwrap(parseEmail(email)), {
        scope: "prototype",
        prototypeId: first,
      }),
    );
  return { ...made, publish, shareWith };
}

// Whom a private prototype opens to, and the way to the page that asks
// whether to open it to anyone.
const PUBLIC = `${PROTOTYPE}/public`;
const opensTo = (who: string, link: string) =>
  `<div class="opens" id="open-to"><p class="none">${who}</p><a href="${PUBLIC}">${link}</a></div>`;
const OPEN_IT = "Open it to anyone who has the link…";
const ALONE = {
  en: opensTo("Nobody but you can open it.", OPEN_IT),
  fr: opensTo(
    "Personne d’autre que vous ne peut l’ouvrir.",
    "L’ouvrir à toute personne qui a le lien…",
  ),
};
const INVITED = opensTo(
  "Only you and the people invited can open it.",
  OPEN_IT,
);

// The form that shares the prototype at PROTOTYPE with someone.
const SHARE = {
  en: `<form class="field" method="post" action="${PROTOTYPE}/access"><label for="email">E-mail address</label><input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off"/><button class="button" type="submit">Give access</button></form>`,
  fr: `<form class="field" method="post" action="${PROTOTYPE}/access"><label for="email">Adresse e-mail</label><input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off"/><button class="button" type="submit">Donner l’accès</button></form>`,
};

const SITE = "https://proto1xxxxxx.prototypes.example/";
// An address to send, and the button that copies it, which the script turns
// on, with what else can be done of it.
const addressOf = (address: string) =>
  `<p><code class="address">${address}</code></p>`;
const COPY = {
  en: (open = "") =>
    `<div class="copy"><button type="button" hidden="" value="${SITE}" data-copied="Address copied." data-uncopied="The address could not be copied. Select it, and copy it yourself.">Copy the address</button>${open}<p role="status"></p></div>`,
  fr: (open = "") =>
    `<div class="copy"><button type="button" hidden="" value="${SITE}" data-copied="Adresse copiée." data-uncopied="L’adresse n’a pas pu être copiée. Sélectionnez-la, et copiez-la vous-même.">Copier l’adresse</button>${open}<p role="status"></p></div>`,
};

// What a page says was just done to the access of someone, with the address
// to send them, if there is one to send.
const told = (email: string, what: string, send = "") =>
  `<section class="done" id="just-done" aria-labelledby="done" tabIndex="-1"><p id="done"><strong>${email}</strong> ${what}</p>${send}</section>`;

// What publishes a version of the prototype at PROTOTYPE, whose latest is
// the one of this number, 0 with none: what it says until the script of the
// page runs, and the form the script turns on, with everything the script
// may say.
const PUBLISH = {
  en: (latest: number) =>
    `<p class="needs-script">Publishing from this page takes a browser that runs its script and lets you choose a folder.</p><form class="publish" hidden="" data-versions="/api/prototypes/proto1xxxxxx/versions" data-page="/spaces/space1xxxxxx/prototypes/proto1xxxxxx" data-latest="${latest}" data-reading="Reading the files…" data-waiting="The application is removing files that this version needs. Waiting to ask it again…" data-sending="Sending the files…" data-publishing="Publishing the version…" data-published="The version is published." data-unchanged="Nothing changed: the version online already has these very files." data-cancelled="Publication cancelled: no version was published." data-unreadable="A file of the folder changed since you chose it, or cannot be read. Choose the folder again." data-unsent="The storage did not take the files, and the version is not published. Try again; if it fails again, whoever runs this application has to look at its storage." data-unknown="The application did not say whether the version is published: it may be, or not. The list of the versions tells." data-removing="The application is still removing files that this version needs, and the version is not published. Try again later." data-failed="The application did not answer as expected, and the version is not published. Check your connection and try again." data-no-folder="This browser gave the files without their folder. Publish from a browser that lets you choose a folder." data-too-many-files="The folder holds more than 200 files, the most a version may." data-file-too-large="A file of the folder is too large: each may take up to 4\u00a0MB." data-version-too-large="The files of the folder are too large together: a version may take up to 20\u00a0MB." data-invalid-prototype-file-path="A file of the folder has a name that an address cannot hold: a question mark, a hash sign, a percent sign, a backslash or a control character in it, or a path of more than 512 characters." data-duplicate-file-path="Two files of the folder have the same path once their names are spelled the same way." data-missing-entry-page="The folder has no index.html file at its root." data-prototype-not-found="This prototype is no longer here to publish to. Reload the page." data-unauthenticated="Your session has ended. Reload the page to sign in, then publish again."><label for="site-folder">Folder of the site</label><p class="hint" id="site-folder-hint">Choose the folder of the site, with its index.html file at the root. Everything in it is published, but for the files and folders whose name starts with a dot. At most 200 files, of 4\u00a0MB each and 20\u00a0MB together.</p><input id="site-folder" type="file" webkitdirectory="" multiple="" required="" aria-describedby="site-folder-hint publish-problem"/><button class="button main" type="submit">Publish</button><button type="button" hidden="">Cancel</button><progress hidden="" aria-label="Progress of the publication"></progress><p role="status"></p><p role="alert" id="publish-problem"></p></form>`,
  fr: (latest: number) =>
    `<p class="needs-script">Publier depuis cette page demande un navigateur qui exécute son script et permet de choisir un dossier.</p><form class="publish" hidden="" data-versions="/api/prototypes/proto1xxxxxx/versions" data-page="/spaces/space1xxxxxx/prototypes/proto1xxxxxx" data-latest="${latest}" data-reading="Lecture des fichiers…" data-waiting="L’application supprime des fichiers dont cette version a besoin. En attente avant de lui redemander…" data-sending="Envoi des fichiers…" data-publishing="Publication de la version…" data-published="La version est publiée." data-unchanged="Rien n’a changé : la version en ligne a déjà exactement ces fichiers." data-cancelled="Publication annulée : aucune version n’a été publiée." data-unreadable="Un fichier du dossier a changé depuis que vous l’avez choisi, ou ne peut pas être lu. Choisissez de nouveau le dossier." data-unsent="Le stockage n’a pas accepté les fichiers, et la version n’est pas publiée. Réessayez ; si cela échoue encore, c’est à la personne qui administre cette application de vérifier son stockage." data-unknown="L’application n’a pas dit si la version est publiée : elle l’est peut-être. La liste des versions le dit." data-removing="L’application est encore en train de supprimer des fichiers dont cette version a besoin, et la version n’est pas publiée. Réessayez plus tard." data-failed="L’application n’a pas répondu comme attendu, et la version n’est pas publiée. Vérifiez votre connexion et réessayez." data-no-folder="Ce navigateur a transmis les fichiers sans leur dossier. Publiez depuis un navigateur qui permet de choisir un dossier." data-too-many-files="Le dossier contient plus de 200 fichiers, le maximum pour une version." data-file-too-large="Un fichier du dossier est trop volumineux : chacun peut faire jusqu’à 4\u202fMo." data-version-too-large="Les fichiers du dossier sont trop volumineux au total : une version peut faire jusqu’à 20\u202fMo." data-invalid-prototype-file-path="Un fichier du dossier a un nom qu’une adresse ne peut pas porter : un point d’interrogation, un croisillon, un signe pour cent, une barre oblique inverse ou un caractère de contrôle, ou un chemin de plus de 512 caractères." data-duplicate-file-path="Deux fichiers du dossier ont le même chemin une fois leurs noms écrits de la même façon." data-missing-entry-page="Le dossier n’a pas de fichier index.html à sa racine." data-prototype-not-found="Ce prototype n’est plus là pour y publier. Rechargez la page." data-unauthenticated="Votre session a pris fin. Rechargez la page pour vous connecter, puis publiez de nouveau."><label for="site-folder">Dossier du site</label><p class="hint" id="site-folder-hint">Choisissez le dossier du site, avec son fichier index.html à la racine. Tout son contenu est publié, sauf les fichiers et dossiers dont le nom commence par un point. Au plus 200 fichiers, de 4\u202fMo chacun et 20\u202fMo au total.</p><input id="site-folder" type="file" webkitdirectory="" multiple="" required="" aria-describedby="site-folder-hint publish-problem"/><button class="button main" type="submit">Publier</button><button type="button" hidden="">Annuler</button><progress hidden="" aria-label="Avancement de la publication"></progress><p role="status"></p><p role="alert" id="publish-problem"></p></form>`,
};

// The script of the page, among the files of the pages at version.
const scriptOf = (version: string) =>
  `<script type="module" src="/assets/${version}/browser/main.js"></script>`;

// The line of someone the prototype at PROTOTYPE, Hero & <more>, is shared
// with, with the button that takes it back, as the page writes it.
function shared(email: string, language: "en" | "fr" = "en") {
  const [remove, from] =
    language === "en" ? ["Remove", "from"] : ["Retirer", "de"];
  return `<li><span>${email}</span><form method="post" action="${PROTOTYPE}/access/removal"><input type="hidden" name="email" value="${email}"/><button class="plain" type="submit" aria-label="${remove} ${email} ${from} Hero &amp; &lt;more&gt;">${remove}</button></form></li>`;
}

describe("the page of a prototype", () => {
  test("is for publishing until there is a version: how to, then where its site will be, that nobody else can open it, how to share it, and the way to delete it", async () => {
    const { ask } = await withPrototype();
    const script = scriptOf(await versionOf(ask));

    const english = await ask(PROTOTYPE, { as: owner });
    const french = await ask(PROTOTYPE, { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.body).toContain(
      "<title>Hero &amp; &lt;more&gt; · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="${SPACE}">Clients</a><div class="top"><h1>Hero &amp; &lt;more&gt;</h1></div><section id="publish"><h2>Publish a version</h2>${PUBLISH.en(0)}</section><section><h2>Address</h2>${addressOf(SITE)}<p class="none">No version is published yet: this address has nothing to show.</p>${COPY.en()}</section><div class="beside"><section><h2>Who can open this prototype</h2>${ALONE.en}${SHARE.en}</section></div><p class="end"><a class="danger" href="${DELETION}">Delete the prototype</a></p>${script}</main>`,
    );
    expect(english.body).toContain(
      `<input type="hidden" name="return" value="${PROTOTYPE}"/>`,
    );
    expect(french.body).toContain(
      "<title>Hero &amp; &lt;more&gt; · Clients · draftbox</title>",
    );
    expect(french.body).toContain(
      `<main id="main"><a class="back" href="${SPACE}">Clients</a><div class="top"><h1>Hero &amp; &lt;more&gt;</h1></div><section id="publish"><h2>Publier une version</h2>${PUBLISH.fr(0)}</section><section><h2>Adresse</h2>${addressOf(SITE)}<p class="none">Aucune version n’est encore publiée : cette adresse n’a rien à montrer.</p>${COPY.fr()}</section><div class="beside"><section><h2>Qui peut ouvrir ce prototype</h2>${ALONE.fr}${SHARE.fr}</section></div><p class="end"><a class="danger" href="${DELETION}">Supprimer le prototype</a></p>${script}</main>`,
    );
  });

  const versionRow = (number: number, day: string, size: string) =>
    `<li><strong>Version ${number}</strong><time datetime="2026-04-0${number}T12:00:00.000Z">${day}</time><span>${size}</span></li>`;

  test("once there is a version, folds publishing beside the title, says that the latest is online to whoever is sent to it, and opens its address", async () => {
    const { ask, publish } = await withPrototype();
    await publish([1], [999]);

    const english = await ask(PROTOTYPE, { as: owner });
    const french = await ask(PROTOTYPE, { as: owner, ...FRENCH });

    expect(english.body).toContain(
      `<div class="top"><h1>Hero &amp; &lt;more&gt;</h1><details class="folded" id="publish"><summary class="button main">Publish a version</summary>${PUBLISH.en(2)}</details></div><section class="done" id="version-2" aria-labelledby="online" tabIndex="-1"><p id="online">Version 2 is online.</p></section><section><h2>Address</h2>${addressOf(SITE)}${COPY.en(`<a class="button" href="${SITE}" aria-label="Open Hero &amp; &lt;more&gt;">Open</a>`)}</section><div class="beside"><section>`,
    );
    expect(english.body).toContain(
      `${SHARE.en}</section><section id="versions"><h2>Versions</h2><ul class="versions">${versionRow(2, "April 2, 2026", "999 bytes")}${versionRow(1, "April 1, 2026", "1 byte")}</ul></section></div><p class="end">`,
    );
    expect(french.body).toContain(
      `<details class="folded" id="publish"><summary class="button main">Publier une version</summary>${PUBLISH.fr(2)}</details></div><section class="done" id="version-2" aria-labelledby="online" tabIndex="-1"><p id="online">La version 2 est en ligne.</p></section><section><h2>Adresse</h2>${addressOf(SITE)}${COPY.fr(`<a class="button" href="${SITE}" aria-label="Ouvrir Hero &amp; &lt;more&gt;">Ouvrir</a>`)}</section>`,
    );
    expect(french.body).toContain(
      `<section id="versions"><h2>Versions</h2><ul class="versions">${versionRow(2, "2 avril 2026", "999\u00a0octets")}${versionRow(1, "1 avril 2026", "1\u00a0octet")}</ul></section>`,
    );
  });

  test("shows its latest three versions, the newest first, each with its day and its size in the unit that reads best, and the earlier ones behind a word", async () => {
    const published = async (...versions: readonly number[][]) => {
      const { ask, publish } = await withPrototype();
      await publish(...versions);
      return [
        await ask(PROTOTYPE, { as: owner }),
        await ask(PROTOTYPE, { as: owner, ...FRENCH }),
      ] as const;
    };

    const [three] = await published([1], [1], [1]);
    const [four, fourInFrench] = await published([1], [1], [1], [1]);
    const [english, french] = await published(
      [1],
      [999],
      [600, 400],
      [999_999],
      [1_000_000],
      [4_000_000, 4_000_000, 4_000_000, 345_678],
    );

    expect(three.body).not.toContain('<details class="more">');
    expect(four.body).toContain(
      '<details class="more"><summary>See the earlier version</summary>',
    );
    expect(fourInFrench.body).toContain(
      '<details class="more"><summary>Voir la version précédente</summary>',
    );
    expect(english.body).toContain(
      `<section id="versions"><h2>Versions</h2><ul class="versions">${[
        versionRow(6, "April 6, 2026", "12.3 MB"),
        versionRow(5, "April 5, 2026", "1 MB"),
        // Cut, not rounded up to a thousand kilobytes.
        versionRow(4, "April 4, 2026", "999 kB"),
      ].join(
        "",
      )}</ul><details class="more"><summary>See the 3 earlier versions</summary><ul class="versions">${[
        versionRow(3, "April 3, 2026", "1 kB"),
        versionRow(2, "April 2, 2026", "999 bytes"),
        versionRow(1, "April 1, 2026", "1 byte"),
      ].join(
        "",
      )}</ul><p class="none">A prototype keeps its latest 50 versions. Publishing a new one then removes the oldest.</p></details></section>`,
    );
    expect(french.body).toContain(
      `<section id="versions"><h2>Versions</h2><ul class="versions">${[
        versionRow(6, "6 avril 2026", "12,3\u202fMo"),
        versionRow(5, "5 avril 2026", "1\u202fMo"),
        versionRow(4, "4 avril 2026", "999\u202fko"),
      ].join(
        "",
      )}</ul><details class="more"><summary>Voir les 3 versions précédentes</summary><ul class="versions">${[
        versionRow(3, "3 avril 2026", "1\u202fko"),
        versionRow(2, "2 avril 2026", "999\u00a0octets"),
        versionRow(1, "1 avril 2026", "1\u00a0octet"),
      ].join(
        "",
      )}</ul><p class="none">Un prototype garde ses 50 dernières versions. En publier une nouvelle supprime alors la plus ancienne.</p></details></section>`,
    );
  });

  test("lists no more versions than a prototype keeps", async () => {
    const { ask, publish } = await withPrototype();
    await publish(...Array.from({ length: 51 }, () => [1]));

    const full = await ask(PROTOTYPE, { as: owner });

    expect(full.body.match(/<strong>Version \d+<\/strong>/g)).toHaveLength(50);
    expect(full.body).toContain("<strong>Version 51</strong>");
    expect(full.body).toContain("See the 47 earlier versions");
  });

  test("tells who can open it: who it is shared with on its own, and how many see the whole space", async () => {
    const { ask, share, shareWith, store } = await withPrototype();
    const shareSpace = (email: string) =>
      store.access.update(unwrap(parseSpaceSlug("space1xxxxxx")), (now) =>
        grant(now, unwrap(parseEmail(owner)), unwrap(parseEmail(email)), {
          scope: "space",
        }),
      );
    const titled = (people: string) =>
      `<section><h2>Who can open this prototype</h2>${INVITED}${people}`;

    await share();
    const one = await ask(PROTOTYPE, { as: owner });
    const oneInFrench = await ask(PROTOTYPE, { as: owner, ...FRENCH });
    await shareSpace("member@example.com");
    await shareWith("zoe@example.com");
    await shareWith("adam@example.com");
    const both = await ask(PROTOTYPE, { as: owner });
    const bothInFrench = await ask(PROTOTYPE, { as: owner, ...FRENCH });

    const more = (sentence: string, link: string) =>
      `<p class="none">${sentence} <a href="${SPACE}/access">${link}</a></p></section>`;
    expect(one.body).toContain(
      titled(
        `${SHARE.en}${more("The person who sees the whole space can open it too.", "Access to the space")}`,
      ),
    );
    expect(oneInFrench.body).toContain(
      `${SHARE.fr}${more("La personne qui voit tout l’espace peut l’ouvrir aussi.", "Accès à l’espace")}`,
    );
    expect(both.body).toContain(
      titled(
        `<ul class="list">${shared("adam@example.com")}${shared("zoe@example.com")}</ul>${SHARE.en}${more("The 2 people who see the whole space can open it too.", "Access to the space")}`,
      ),
    );
    expect(bothInFrench.body).toContain(
      `${SHARE.fr}${more("Les 2 personnes qui voient tout l’espace peuvent l’ouvrir aussi.", "Accès à l’espace")}`,
    );
  });

  test("is the one page that may run a script, of its own host, which may ask that host and send to where uploads go: no other page may, nor the answer to anyone else at its address", async () => {
    const { ask, share } = await withPrototype();
    await share();

    const page = await ask(PROTOTYPE, { as: owner });
    const refused = await ask(`${PROTOTYPE}/access`, {
      method: "POST",
      as: owner,
      form: { email: "nobody" },
    });
    const others = [
      await ask(PROTOTYPE, { as: outsider }),
      await ask(PROTOTYPE),
      await ask(SPACE, { as: owner }),
      await ask(DELETION, { as: owner }),
      await ask(`${PROTOTYPE}/access`, {
        method: "POST",
        as: owner,
        form: { email: "guest@example.com" },
      }),
    ];

    expect(page.headers).toMatchObject(publishingPageHeaders(UPLOADS));
    expect(page.headers["content-security-policy"]).toBe(
      "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self'; connect-src 'self' https://storage.example/files/bucket/",
    );
    // The page again, with what kept a share from being taken.
    expect(refused.status).toBe(422);
    expect(refused.body).toContain('<script type="module"');
    expect(refused.headers).toMatchObject(publishingPageHeaders(UPLOADS));
    expect(others.map(({ status }) => status)).toEqual([
      404, 303, 200, 200, 303,
    ]);
    for (const other of others) {
      expect(other.headers).toMatchObject(PAGE_HEADERS);
      expect(other.body).not.toContain("<script");
    }
  });

  test("is not found by anyone but the owner of the space, nor at an address that names no prototype of the space", async () => {
    const { ask, share, shareWith } = await withPrototype();
    await share();
    await shareWith("guest@example.com");
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Two" },
    });

    const answers = [
      // Who views the whole space, who views the prototype, who views
      // nothing of it.
      await ask(PROTOTYPE, { as: outsider }),
      await ask(PROTOTYPE, { as: "guest@example.com" }),
      await ask(PROTOTYPE, { as: "stranger@example.com" }),
      await ask("/spaces/space2xxxxxx/prototypes/proto1xxxxxx", { as: owner }),
      await ask(`${SPACE}/prototypes/proto9xxxxxx`, { as: owner }),
      await ask(`${SPACE}/prototypes/Hero`, { as: owner }),
      await ask("/spaces/Clients/prototypes/proto1xxxxxx", { as: owner }),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("is not found at an address that is not one of a prototype, whatever is asked of the prototypes", async () => {
    const { ask, store } = await withPrototype();
    const real = viewPrototype(store);
    const { ask: lax } = await withSpace({
      // Reads the one prototype, whatever the prototype it is asked.
      viewPrototype: {
        execute: ({ actor }) => real.execute({ actor, prototypeId: first }),
      },
    });

    const known = await ask(PROTOTYPE, { as: owner });
    const asked = await lax(`${SPACE}/prototypes/Hero`, { as: owner });

    expect(known.status).toBe(200);
    expect(asked.status).toBe(404);
  });

  // The script of the page reads the page again after a publication
  // when it is at this address: nothing a form sent is ever shown there.
  test("takes no form at its own address", async () => {
    const { ask } = await withPrototype();

    const sent = await ask(PROTOTYPE, {
      as: owner,
      method: "POST",
      form: { email: "viewer@example.com" },
    });

    expect(sent.status).toBe(404);
  });

  test("sends who is not signed in to sign in and come back", async () => {
    const { ask } = await withPrototype();

    const read = await ask(`${PROTOTYPE}?from=list`);

    expect(read.status).toBe(303);
    expect(read.headers).toMatchObject({
      location: `/sign-in?return=${encodeURIComponent(`${PROTOTYPE}?from=list`)}`,
    });
  });
});

describe("the sharing of a prototype", () => {
  const GIVE_TO = `${PROTOTYPE}/access`;
  const TAKE_BACK = `${PROTOTYPE}/access/removal`;
  // A setup where the owner can share the prototype at PROTOTYPE, Hero &
  // <more>, and take that back.
  async function withSharing(overrides: Parameters<typeof setup>[0] = {}) {
    const made = await withSpace(overrides);
    await made.add("Hero & <more>");
    const give = (email: string, as = owner, path = GIVE_TO) =>
      made.ask(path, { method: "POST", as, form: { email } });
    const remove = (email: string, as = owner, path = TAKE_BACK) =>
      made.ask(path, { method: "POST", as, form: { email } });
    return { ...made, give, remove };
  }

  test("lets the owner of the space share it with someone alone, and lists them in the order of their characters, once", async () => {
    const { ask, give } = await withSharing();

    const given = await give("  Zoe@Example.com ");
    await give("anna@example.com");
    await give("zoe@example.com");
    const english = await ask(PROTOTYPE, { as: owner });
    const french = await ask(PROTOTYPE, { as: owner, ...FRENCH });
    const access = await ask(ACCESS, { as: owner });

    expect(given.status).toBe(303);
    expect(given.headers).toMatchObject({ location: `${PROTOTYPE}#just-done` });
    expect(given.body).toBe("");
    expect(english.body).toContain(
      `<section><h2>Who can open this prototype</h2>${INVITED}<ul class="list">${shared("anna@example.com")}${shared("zoe@example.com")}</ul>${SHARE.en}</section>`,
    );
    expect(french.body).toContain(
      `<ul class="list">${shared("anna@example.com", "fr")}${shared("zoe@example.com", "fr")}</ul>`,
    );
    // Alone: not the whole space.
    expect(access.body).toContain(
      `Nobody but you sees the whole space.</p>${GIVE.en}<section><h2>Who can open a single prototype</h2>`,
    );
  });

  test("shares it with someone who views the whole space already, apart from that", async () => {
    const { ask, give, share } = await withSharing();
    await share();

    const given = await give(outsider);
    const after = await ask(PROTOTYPE, { as: owner });

    expect(given.status).toBe(303);
    expect(after.body).toContain(`<ul class="list">${shared(outsider)}</ul>`);
  });

  test("lets the owner take back a share, and leaves what the person views of the whole space", async () => {
    const { ask, give, remove, share } = await withSharing();
    await share();
    await give(outsider);
    await give("anna@example.com");

    const removed = await remove(` ${outsider.toUpperCase()} `);
    const after = await ask(PROTOTYPE, { as: owner });
    const access = await ask(ACCESS, { as: owner });

    expect(removed.status).toBe(303);
    expect(removed.headers).toMatchObject({
      location: `${PROTOTYPE}#just-done`,
    });
    expect(removed.body).toBe("");
    expect(after.body).toContain(
      `<ul class="list">${shared("anna@example.com")}</ul>`,
    );
    expect(access.body).toContain(
      `${WHO.en}<ul class="list"><li><span>${outsider}</span>`,
    );
  });

  test("shares it with nobody under what is no e-mail address: it says what to enter, and keeps what was sent", async () => {
    const { ask, give } = await withSharing();

    const english = await give('a"b@c');
    const french = await ask(GIVE_TO, {
      method: "POST",
      as: owner,
      form: { email: 'a"b@c' },
      ...FRENCH,
    });
    const after = await ask(PROTOTYPE, { as: owner });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      "<title>Error: Hero &amp; &lt;more&gt; · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><section class="problem" aria-labelledby="problem" tabIndex="-1" autoFocus=""><h2 id="problem">There is a problem</h2><a id="refusal" href="#email">Enter an e-mail address, like name@example.com.</a></section><a class="back" href="${SPACE}">Clients</a><div class="top"><h1>Hero &amp; &lt;more&gt;</h1></div>`,
    );
    expect(english.body).toContain(
      '<input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off" value="a&quot;b@c" aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(english.body).toContain(
      '<input type="hidden" name="return" value="/"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      "<title>Erreur : Hero &amp; &lt;more&gt; · Clients · draftbox</title>",
    );
    expect(french.body).toContain(
      '<a id="refusal" href="#email">Saisissez une adresse e-mail, comme nom@example.com.</a>',
    );
    expect(after.body).toContain("Nobody but you can open it.");
  });

  test("does not share it with its owner: it says the space is theirs", async () => {
    const { ask, give } = await withSharing();

    const english = await give(" Owner@Example.com ");
    const french = await ask(GIVE_TO, {
      method: "POST",
      as: owner,
      form: { email: " Owner@Example.com " },
      ...FRENCH,
    });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      '<a id="refusal" href="#email">This is your own address: the space is yours, and you see all of it.</a>',
    );
    expect(english.body).toContain(
      'value=" Owner@Example.com " aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      '<a id="refusal" href="#email">C’est votre propre adresse : l’espace est à vous, et vous le voyez en entier.</a>',
    );
  });

  test("shares it with nobody once the space gives as many accesses as it may: it says so, and the address is not said to be wrong", async () => {
    const { ask, give } = await withSharing({
      grantAccess: {
        execute: async () => ({ ok: false, error: "too-many-grants" }),
      },
    });

    const english = await give("guest@example.com");
    const french = await ask(GIVE_TO, {
      method: "POST",
      as: owner,
      form: { email: "guest@example.com" },
      ...FRENCH,
    });

    expect(english.status).toBe(409);
    expect(english.body).toContain(
      '<a id="refusal" href="#email">This space already gives 500 accesses, the most one may.</a>',
    );
    expect(english.body).toContain(
      '<input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off" value="guest@example.com" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(409);
    expect(french.body).toContain(
      '<a id="refusal" href="#email">Cet espace donne déjà 500 accès, le maximum autorisé.</a>',
    );
  });

  test("is not found when the space is gone by the time someone is let in", async () => {
    const { give } = await withSharing({
      grantAccess: {
        execute: async () => ({ ok: false, error: "space-not-found" }),
      },
    });

    const given = await give("guest@example.com");

    expect(given.status).toBe(404);
    expect(given.body).toContain("<h1>Page not found</h1>");
  });

  test("is not found when the space is gone by the time a share is taken back, and nothing is carried as done", async () => {
    const { remove } = await withSharing({
      revokeAccess: {
        execute: async () => ({ ok: false, error: "space-not-found" }),
      },
    });

    const removed = await remove("guest@example.com");

    expect(removed.status).toBe(404);
    expect(removed.body).toContain("<h1>Page not found</h1>");
    expect(removed.kept).toEqual([]);
  });

  test("is not found by anyone but the owner, nor at an address that names no prototype of the space, and changes nothing", async () => {
    const { ask, give, remove, share } = await withSharing();
    await share();
    await give("guest@example.com");
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Two" },
    });
    await ask("/spaces/space2xxxxxx/prototypes", {
      method: "POST",
      as: owner,
      form: { label: "Elsewhere" },
    });
    const elsewhere = `${SPACE}/prototypes/proto2xxxxxx`;
    const unknown = `${SPACE}/prototypes/proto9xxxxxx`;
    const malformed = `${SPACE}/prototypes/Hero`;
    const other = "/spaces/Clients/prototypes/proto1xxxxxx";
    const guest = "guest@example.com";

    const answers = [
      // Who views the whole space, who views the prototype, who views
      // nothing of it; also when what they send is no address, or theirs.
      await give("late@example.com", outsider),
      await give("nobody", outsider),
      await give(outsider, outsider),
      await remove(guest, outsider),
      await give("late@example.com", guest),
      await remove(guest, guest),
      await give("late@example.com", "stranger@example.com"),
      await remove(guest, "stranger@example.com"),
      // The prototype of another space, one there is not, and an address
      // that names none.
      await give(guest, owner, `${elsewhere}/access`),
      await remove(guest, owner, `${elsewhere}/access/removal`),
      await give(guest, owner, `${unknown}/access`),
      await remove(guest, owner, `${unknown}/access/removal`),
      await give(guest, owner, `${malformed}/access`),
      await remove(guest, owner, `${malformed}/access/removal`),
      await give(guest, owner, `${other}/access`),
      await remove(guest, owner, `${other}/access/removal`),
    ];
    const after = await ask(PROTOTYPE, { as: owner });
    const two = await ask("/spaces/space2xxxxxx/access", { as: owner });

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
    expect(after.body).toContain(`<ul class="list">${shared(guest)}</ul>`);
    expect(two.body).not.toContain("Who can open a single prototype");
  });

  test("is not found at an address that is not one of a prototype of a space, whoever asks", async () => {
    const { ask } = await withSharing();
    const form = { email: "guest@example.com" };

    const answers = [
      `${SPACE}/prototypes/Hero/access`,
      `${SPACE}/prototypes/Hero/access/removal`,
      "/spaces/Clients/prototypes/proto1xxxxxx/access",
      "/spaces/Clients/prototypes/proto1xxxxxx/access/removal",
    ].map((path) => ask(path, { method: "POST", form }));

    for (const answer of await Promise.all(answers)) {
      expect(answer.status).toBe(404);
    }
  });

  test("reads no form from anyone but the owner, nor at an address that names no prototype of the space: not found", async () => {
    const { ask, share } = await withSharing();
    await share();
    const unknown = `${SPACE}/prototypes/proto9xxxxxx`;

    const answers = (
      [
        [GIVE_TO, outsider],
        [TAKE_BACK, outsider],
        [GIVE_TO, "stranger@example.com"],
        [TAKE_BACK, "stranger@example.com"],
        [`${unknown}/access`, owner],
        [`${unknown}/access/removal`, owner],
      ] as const
    ).map(([path, as]) => ask(path, { method: "POST", as, form: {} }));

    for (const answer of await Promise.all(answers)) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("sends who is not signed in to sign in and come back to the page of the prototype, and changes nothing for them", async () => {
    const { ask, give } = await withSharing();
    await give("guest@example.com");
    const back = `/sign-in?return=${encodeURIComponent(PROTOTYPE)}`;

    const given = await ask(GIVE_TO, {
      method: "POST",
      form: { email: "late@example.com" },
    });
    const removed = await ask(TAKE_BACK, {
      method: "POST",
      form: { email: "guest@example.com" },
    });
    const after = await ask(PROTOTYPE, { as: owner });

    for (const sent of [given, removed]) {
      expect(sent.status).toBe(200);
      expect(goesOnTo(sent)).toEqual([back, back]);
    }
    expect(after.body).toContain(
      `<ul class="list">${shared("guest@example.com")}</ul>`,
    );
  });

  test.each([
    { sent: "no address to share with", path: "access", form: {} },
    { sent: "no address to take back", path: "access/removal", form: {} },
    {
      sent: "what is no address to take back",
      path: "access/removal",
      form: { email: "nobody" },
    },
    {
      sent: "more than an address to take back",
      path: "access/removal",
      form: { email: "guest@example.com", prototype: "proto1xxxxxx" },
    },
  ])("changes nothing for a form that has $sent", async ({ path, form }) => {
    const { ask, give } = await withSharing();
    await give("guest@example.com");

    const asked = await ask(`${PROTOTYPE}/${path}`, {
      method: "POST",
      as: owner,
      form,
    });
    const after = await ask(PROTOTYPE, { as: owner });

    expect(asked.status).toBe(400);
    expect(asked.body).toBe("");
    expect(after.body).toContain(
      `<ul class="list">${shared("guest@example.com")}</ul>`,
    );
  });
});

describe("what was just done to an access", () => {
  // What a browser keeps of the cookie that carries it: the pair it sends
  // back, and what it was told of it.
  const NAME = "__Host-just-done";
  const carried = ({ kept }: { kept: readonly string[] }) => {
    const [pair = "", ...attributes] = (
      kept.find((cookie) => cookie.startsWith(`${NAME}=`)) ?? ""
    ).split("; ");
    return { cookies: [pair], attributes };
  };
  const ACCESS = `${SPACE}/access`;
  async function withShares() {
    const made = await withPrototype();
    const change = (path: string, email: string) =>
      made.ask(path, { method: "POST", as: owner, form: { email } });
    // The page, as the browser is sent to it after the form.
    const read = (page: string, cookies: readonly string[], language = {}) =>
      made.ask(page, { as: owner, cookies, ...language });
    return { ...made, change, read };
  }
  const ZOE = "zoe@example.com";

  test("is carried for a minute by a cookie that no script and no other site reaches, and by nothing in the address", async () => {
    const { change } = await withShares();

    const given = await change(`${PROTOTYPE}/access`, " Zoe@example.com ");

    expect(given.headers).toMatchObject({ location: `${PROTOTYPE}#just-done` });
    expect(carried(given).attributes.toSorted()).toEqual([
      "HttpOnly",
      "Max-Age=60",
      "Path=/",
      "SameSite=Strict",
      "Secure",
    ]);
  });

  test("is told once by the page of the prototype, over the people it is shared with, with its address to send, and the cookie is forgotten", async () => {
    const { change, read, publish } = await withShares();
    const { cookies } = carried(await change(`${PROTOTYPE}/access`, ZOE));

    const before = await read(PROTOTYPE, cookies);
    const beforeInFrench = await read(PROTOTYPE, cookies, FRENCH);
    await publish([1]);
    const english = await read(PROTOTYPE, cookies);
    const french = await read(PROTOTYPE, cookies, FRENCH);
    const again = await read(PROTOTYPE, []);

    const title = "<h2>Who can open this prototype</h2>";
    const send = {
      en: addressOf(SITE) + COPY.en(),
      fr: addressOf(SITE) + COPY.fr(),
    };
    expect(before.body).toContain(
      `${title}${told(ZOE, "can open this prototype as soon as a version is published. draftbox sends no e-mail: send them this address.", send.en)}${INVITED}<ul class="list">${shared(ZOE)}</ul>`,
    );
    expect(beforeInFrench.body).toContain(
      told(
        ZOE,
        "pourra ouvrir ce prototype dès qu’une version sera publiée. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
        send.fr,
      ),
    );
    expect(english.body).toContain(
      `${title}${told(ZOE, "can open this prototype. draftbox sends no e-mail: send them this address.", send.en)}${INVITED}<ul class="list">${shared(ZOE)}</ul>`,
    );
    expect(french.body).toContain(
      told(
        ZOE,
        "peut ouvrir ce prototype. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
        send.fr,
      ),
    );
    expect(english.kept).toEqual([`${NAME}=; Max-Age=0; Path=/; Secure`]);
    expect(again.body).not.toContain('aria-labelledby="done"');
    expect(again.kept).toEqual([]);
  });

  test("is told of a share that was taken back, also when the person still opens the prototype with the whole space", async () => {
    const { change, read, share } = await withShares();
    await share();
    await change(`${PROTOTYPE}/access`, ZOE);
    await change(`${PROTOTYPE}/access`, outsider);

    const gone = carried(await change(`${PROTOTYPE}/access/removal`, ZOE));
    const still = carried(
      await change(`${PROTOTYPE}/access/removal`, outsider),
    );

    expect((await read(PROTOTYPE, gone.cookies)).body).toContain(
      told(ZOE, "can no longer open this prototype."),
    );
    expect((await read(PROTOTYPE, gone.cookies, FRENCH)).body).toContain(
      told(ZOE, "ne peut plus ouvrir ce prototype."),
    );
    expect((await read(PROTOTYPE, still.cookies)).body).toContain(
      told(
        outsider,
        "no longer has an access of their own, but can still open this prototype, as they see the whole space.",
      ),
    );
    expect((await read(PROTOTYPE, still.cookies, FRENCH)).body).toContain(
      told(
        outsider,
        "n’a plus d’accès à part, mais peut encore ouvrir ce prototype, car cette personne voit tout l’espace.",
      ),
    );
  });

  test("is told by the page of the access of the space for the whole space, over who sees it, with the address of the space", async () => {
    const { change, read, shareWith } = await withShares();
    await shareWith("guest@example.com");

    const given = carried(await change(ACCESS, ZOE));
    const english = await read(ACCESS, given.cookies);
    const french = await read(ACCESS, given.cookies, FRENCH);
    const gone = carried(await change(`${ACCESS}/removal`, ZOE));
    await change(ACCESS, "guest@example.com");
    const still = carried(
      await change(`${ACCESS}/removal`, "guest@example.com"),
    );

    const space = addressOf(`${ORIGIN}${SPACE}`);
    expect(english.body).toContain(
      `<h2>Who sees the whole space</h2>${told(ZOE, "sees the whole space. draftbox sends no e-mail: send them this address.", space)}<ul class="list">${line(ZOE)}</ul>`,
    );
    expect(english.kept).toEqual([`${NAME}=; Max-Age=0; Path=/; Secure`]);
    expect(french.body).toContain(
      told(
        ZOE,
        "voit tout l’espace. draftbox n’envoie pas d’e-mail : envoyez-lui cette adresse.",
        space,
      ),
    );
    expect((await read(ACCESS, gone.cookies)).body).toContain(
      told(ZOE, "no longer sees the whole space."),
    );
    expect((await read(ACCESS, gone.cookies, FRENCH)).body).toContain(
      told(ZOE, "ne voit plus tout l’espace."),
    );
    expect((await read(ACCESS, still.cookies)).body).toContain(
      told(
        "guest@example.com",
        "no longer sees the whole space, but can still open what is shared with them below.",
      ),
    );
    expect((await read(ACCESS, still.cookies, FRENCH)).body).toContain(
      told(
        "guest@example.com",
        "ne voit plus tout l’espace, mais peut encore ouvrir ce qui est partagé avec cette personne ci-dessous.",
      ),
    );
  });

  test("is not told of an access taken back from who had none, who is sent to the page all the same", async () => {
    const { change } = await withShares();

    for (const page of [PROTOTYPE, SPACE]) {
      const removed = await change(`${page}/access/removal`, ZOE);

      expect(removed.status).toBe(303);
      expect(removed.kept).toEqual([]);
    }
  });

  test("is not told by another page, which leaves it to its own", async () => {
    const { change, read } = await withShares();
    const { cookies } = carried(await change(`${PROTOTYPE}/access`, ZOE));

    const other = await read(ACCESS, cookies);

    expect(other.body).not.toContain('aria-labelledby="done"');
    expect(other.kept).toEqual([]);
  });

  test("is not told once it is no longer so", async () => {
    const { change, read } = await withShares();
    const given = carried(await change(`${PROTOTYPE}/access`, ZOE));
    const gone = carried(await change(`${PROTOTYPE}/access/removal`, ZOE));

    const notGiven = await read(PROTOTYPE, given.cookies);
    await change(`${PROTOTYPE}/access`, ZOE);
    const notGone = await read(PROTOTYPE, gone.cookies);

    expect(notGiven.body).not.toContain('aria-labelledby="done"');
    expect(notGone.body).not.toContain('aria-labelledby="done"');
  });

  test.each([
    ["nothing", ""],
    ["no such thing", `path=${PROTOTYPE}&did=sold&email=${ZOE}`],
    ["nobody", `path=${PROTOTYPE}&did=gave&email=zoe`],
    ["no page", `did=gave&email=${ZOE}`],
  ])("is not read of a cookie that tells of %s", async (_, value) => {
    const { change, read } = await withShares();
    await change(`${PROTOTYPE}/access`, ZOE);

    const answer = await read(PROTOTYPE, [
      `${NAME}=${encodeURIComponent(value)}`,
    ]);

    expect(answer.status).toBe(200);
    expect(answer.body).not.toContain('aria-labelledby="done"');
    expect(answer.kept).toEqual([]);
  });

  test.each([
    ["the prototype", `${PROTOTYPE}/access`],
    ["the space", ACCESS],
  ])(
    "is neither carried from a form of %s that is not taken, nor told by its answer",
    async (_, path) => {
      const { ask, change } = await withShares();
      const { cookies } = carried(await change(path, ZOE));

      const refused = await ask(path, {
        method: "POST",
        as: owner,
        cookies,
        form: { email: owner },
      });

      expect(refused.status).toBe(422);
      expect(refused.kept).toEqual([]);
      expect(refused.body).not.toContain('aria-labelledby="done"');
    },
  );
});

describe("a prototype that its owner opens to anyone", () => {
  const TITLE = "<h1>Make Hero &amp; &lt;more&gt; public?</h1>";
  const post = { method: "POST", as: owner };
  const SEEN = [
    "You can go back to private at any time. The link then opens it to the people invited alone, but what others saw or copied is not taken back. Made public again, it has the same link.",
    "Search engines are asked not to list it, and may not obey.",
  ] as const;
  const SEEN_IN_FRENCH = [
    "Vous pouvez repasser en privé à tout moment. Le lien ne l’ouvre alors plus qu’aux personnes invitées, mais ce que d’autres ont vu ou copié n’est pas repris. Rendu public de nouveau, il garde le même lien.",
    "Il est demandé aux moteurs de recherche de ne pas le référencer, mais ils peuvent ne pas en tenir compte.",
  ] as const;
  const PASSED_ON = {
    en: "The link can be passed on, and you will not know who opens it. Someone whose access you took back can open it again.",
    fr: "Le lien peut être transmis, et vous ne saurez pas qui l’ouvre. Une personne à qui vous avez retiré l’accès peut de nouveau l’ouvrir.",
  };
  const NEXT = {
    en: "The next versions are public too, as soon as they are published, also when an application publishes them for you.",
    fr: "Les prochaines versions sont publiques aussi, dès leur publication, y compris quand une application les publie pour vous.",
  };
  const list = (...items: readonly string[]) =>
    `<ul class="points">${items.map((item) => `<li>${item}</li>`).join("")}</ul>`;
  const answers = (action: string, cancel: string, button: string) =>
    `<form class="choice" method="post" action="${action}"><a class="button" href="${PROTOTYPE}">${cancel}</a><button class="button main" type="submit">${button}</button></form></main>`;

  const openTo = async ({ store }: ReturnType<typeof setup>) =>
    (await store.prototypes.findById(first))?.openTo;

  test("is asked first what that gives, with the way back on the left and the one to make it public on the right, in both languages", async () => {
    const made = await withPrototype();
    const { ask } = made;

    const english = await ask(PUBLIC, { as: owner });
    const french = await ask(PUBLIC, { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.headers).toMatchObject(PAGE_HEADERS);
    expect(english.body).toContain(
      "<title>Make Hero &amp; &lt;more&gt; public? · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="${PROTOTYPE}">Hero &amp; &lt;more&gt;</a><div class="top">${TITLE}</div><p>Anyone who has this link will open it, without signing in:</p>${addressOf(SITE)}${list(PASSED_ON.en, NEXT.en, ...SEEN)}${answers(PUBLIC, "Cancel", "Make public")}`,
    );
    expect(french.body).toContain(
      `<h1>Rendre Hero &amp; &lt;more&gt; public ?</h1></div><p>Toute personne qui a ce lien l’ouvrira, sans se connecter :</p>${addressOf(SITE)}${list(PASSED_ON.fr, NEXT.fr, ...SEEN_IN_FRENCH)}${answers(PUBLIC, "Annuler", "Rendre public")}`,
    );
    // Asking opens nothing.
    expect(await openTo(made)).toEqual({ kind: "invited" });
  });

  test("names the applications that may publish for its owner, each by its address, and no other", async () => {
    const { ask, store } = await withPrototype();
    const allow = (
      person: string,
      client: string,
      name: string | undefined,
      ...scopes: readonly ("read" | "publish")[]
    ) =>
      store.allow({
        person: unwrap(parseEmail(person)),
        client: unwrap(parseClientId(client)),
        name: name === undefined ? undefined : clientNameOf(name),
        scopes: new Set(scopes),
        allowedAt: new Date("2026-03-05T23:30:00Z"),
        lasts: 3600,
        holds: [{ kind: "RefreshToken", lasts: 3600 }],
      });
    await allow(owner, "https://one.example/a.json", "A & B", "publish");
    await allow(owner, "https://two.example/b.json", "Reader", "read");
    await allow(outsider, "https://six.example/c.json", "Not mine", "publish");

    const one = await ask(PUBLIC, { as: owner });
    await allow(
      owner,
      "https://tre.example/d.json",
      undefined,
      "read",
      "publish",
    );
    const two = await ask(PUBLIC, { as: owner });
    const french = await ask(PUBLIC, { as: owner, ...FRENCH });

    const first =
      '<bdi>A &amp; B</bdi> <span class="hint"><strong>one.example</strong><small>/a.json</small></span>';
    const nameless = (text: string) =>
      `<span class="unnamed">${text}</span> <span class="hint"><strong>tre.example</strong><small>/d.json</small></span>`;
    expect(one.body).toContain(
      `<li>${NEXT.en} The applications that can for now:<ul><li>${first}</li></ul><a href="/agents">See them, or revoke one</a></li>`,
    );
    for (const { body } of [one, two]) {
      expect(body).not.toContain("Reader");
      expect(body).not.toContain("Not mine");
    }
    expect(two.body).toContain(`<li>${first}</li>`);
    expect(two.body).toContain(`<li>${nameless("Unnamed application")}</li>`);
    expect(french.body).toContain(
      `${NEXT.fr} Les applications qui le peuvent pour l’instant :<ul>`,
    );
    expect(french.body).toContain(nameless("Application sans nom"));
    expect(french.body).toContain(
      '<a href="/agents">Les voir, ou en révoquer une</a>',
    );
  });

  test("is public once they confirm, which its page says with the day and the way back, and is private at once when they take it", async () => {
    const made = await withPrototype();
    const { ask, shareWith } = made;
    await shareWith("zoe@example.com");

    const opened = await ask(PUBLIC, post);
    const page = await ask(PROTOTYPE, { as: owner });
    const french = await ask(PROTOTYPE, { as: owner, ...FRENCH });
    const asked = await ask(PUBLIC, { as: owner });
    const askedInFrench = await ask(PUBLIC, { as: owner, ...FRENCH });
    const wasOpenTo = await openTo(made);
    const closed = await ask(`${PUBLIC}/removal`, post);
    const after = await ask(PROTOTYPE, { as: owner });

    expect(opened).toMatchObject({
      status: 303,
      headers: { location: `${PROTOTYPE}#open-to` },
      body: "",
    });
    expect(wasOpenTo).toEqual({ kind: "anyone", since: expect.any(Date) });
    const state = (words: string, button: string) =>
      `<div class="opens notice" id="open-to"><p>${words}</p><form method="post" action="${PUBLIC}/removal"><button type="submit">${button}</button></form></div><ul class="list">`;
    const ANYONE =
      "Anyone who has the link can open it, without signing in, since March 7, 2026.";
    const TOUS =
      "Toute personne qui a le lien peut l’ouvrir, sans se connecter, depuis le 7 mars 2026.";
    // Those who were invited are still listed.
    expect(page.body).toContain(
      `${state(ANYONE, "Back to private")}${shared("zoe@example.com")}</ul>`,
    );
    expect(page.body).not.toContain(OPEN_IT);
    expect(french.body).toContain(state(TOUS, "Repasser en privé"));
    // Asked again, it offers the way back.
    expect(asked.body).toContain(
      `<h1>Hero &amp; &lt;more&gt; is public</h1></div><p>${ANYONE}</p>${addressOf(SITE)}${list(PASSED_ON.en, NEXT.en, ...SEEN)}${answers(`${PUBLIC}/removal`, "Keep it public", "Back to private")}`,
    );
    expect(askedInFrench.body).toContain(
      `<h1>Hero &amp; &lt;more&gt; est public</h1></div><p>${TOUS}</p>`,
    );
    expect(askedInFrench.body).toContain(
      answers(`${PUBLIC}/removal`, "Le laisser public", "Repasser en privé"),
    );
    expect(closed).toMatchObject({
      status: 303,
      headers: { location: `${PROTOTYPE}#open-to` },
      body: "",
    });
    expect(after.body).toContain(`${INVITED}<ul class="list">`);
    expect(await openTo(made)).toEqual({ kind: "invited" });
  });

  test("is not said to be closed to someone whose access is taken back while it is public", async () => {
    const { ask, shareWith } = await withPrototype();
    await shareWith("zoe@example.com");
    await ask(PUBLIC, post);

    const removed = await ask(`${PROTOTYPE}/access/removal`, {
      ...post,
      form: { email: "zoe@example.com" },
    });
    const cookies = removed.kept.map((cookie) => cookie.split(";", 1).join());
    const english = await ask(PROTOTYPE, { as: owner, cookies });
    const french = await ask(PROTOTYPE, { as: owner, cookies, ...FRENCH });

    expect(english.body).toContain(
      told(
        "zoe@example.com",
        "no longer has an access of their own, but can still open this prototype, as anyone who has its link can.",
      ),
    );
    expect(french.body).toContain(
      told(
        "zoe@example.com",
        "n’a plus d’accès à part, mais peut encore ouvrir ce prototype, comme toute personne qui a son lien.",
      ),
    );
  });

  test("is opened and closed by nobody but its owner, nor at an address that names no prototype of the space", async () => {
    const made = await withPrototype();
    const { ask, share } = made;
    await share();
    await ask("/spaces/new", { ...post, form: { name: "Two" } });
    const wrong = [
      "/spaces/space2xxxxxx/prototypes/proto1xxxxxx/public",
      "/spaces/Clients/prototypes/proto1xxxxxx/public",
      `${SPACE}/prototypes/proto9xxxxxx/public`,
      `${SPACE}/prototypes/Hero/public`,
    ];
    const tries = async () => [
      await ask(PUBLIC, { as: outsider }),
      await ask(PUBLIC, { method: "POST", as: outsider }),
      await ask(`${PUBLIC}/removal`, { method: "POST", as: outsider }),
      ...(await Promise.all(
        wrong.flatMap((path) => [
          ask(path, { as: owner }),
          ask(path, post),
          ask(`${path}/removal`, post),
        ]),
      )),
    ];

    const whilePrivate = await tries();
    expect(await openTo(made)).toEqual({ kind: "invited" });
    await ask(PUBLIC, post);
    const whilePublic = await tries();
    expect(await openTo(made)).toMatchObject({ kind: "anyone" });

    for (const answer of [...whilePrivate, ...whilePublic]) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
  });

  test.each([
    ["another origin", { origin: "https://elsewhere.example" }],
    ["no origin", { origin: null }],
    ["another site", { from: "cross-site" }],
  ])("is neither opened nor closed by a form from %s", async (_, asked) => {
    const made = await withPrototype();
    const { ask } = made;

    const opened = await ask(PUBLIC, { ...post, ...asked });
    expect(opened.status).toBe(403);
    expect(await openTo(made)).toEqual({ kind: "invited" });

    await ask(PUBLIC, post);
    const closed = await ask(`${PUBLIC}/removal`, { ...post, ...asked });
    expect(closed.status).toBe(403);
    expect(await openTo(made)).toMatchObject({ kind: "anyone" });
  });

  test("is asked and offered nowhere where public links are switched off, and one that was public is said to be private, with the way to have it so for good", async () => {
    const made = await withPrototype({ publicLinks: false });
    const { ask, store } = made;

    const page = await ask(PROTOTYPE, { as: owner });
    const asked = await ask(PUBLIC, { as: owner });
    await store.prototypes.open(first, unwrap(parseEmail(owner)), {
      kind: "anyone",
      since: new Date("2026-03-07T12:00:00Z"),
    });
    const marked = await ask(PROTOTYPE, { as: owner });
    const french = await ask(PROTOTYPE, { as: owner, ...FRENCH });
    const closed = await ask(`${PUBLIC}/removal`, post);

    expect(page.body).toContain(
      '<div class="opens" id="open-to"><p class="none">Nobody but you can open it.</p></div>',
    );
    expect(asked.status).toBe(404);
    expect(marked.body).toContain(
      "<p>You made it public on March 7, 2026, but public links are now switched off here: only you and the people invited can open it.</p>",
    );
    expect(marked.body).toContain(
      '<button type="submit">Back to private</button>',
    );
    expect(french.body).toContain(
      "<p>Vous l’avez rendu public le 7 mars 2026, mais les liens publics sont désormais désactivés ici : seules les personnes invitées et vous pouvez l’ouvrir.</p>",
    );
    expect(closed.status).toBe(303);
    expect(await openTo(made)).toEqual({ kind: "invited" });
  });

  test("is marked as public on its space and on the spaces, to whoever sees it there", async () => {
    const { ask, add, share, shareWith, publish } = await withPrototype();
    await add("Pricing");
    await publish([1]);
    const before = await ask(SPACE, { as: owner });
    await ask(PUBLIC, post);
    await share();
    await shareWith(another);

    const spaces = await ask("/", { as: owner });
    const day =
      '<time datetime="2026-04-01T12:00:00.000Z"><span>Published on </span>April 1, 2026</time>';
    const mark = '<span class="open">Public</span><span class="holds">';

    expect(before.body).not.toContain('class="open"');
    expect((await ask(SPACE, { as: owner })).body).toContain(
      `<li><a href="${PROTOTYPE}">Hero &amp; &lt;more&gt;</a>${mark}Version 1</span>${day}</li><li><a href="${SPACE}/prototypes/proto2xxxxxx">Pricing</a><span class="holds">`,
    );
    expect((await ask(SPACE, { as: outsider })).body).toContain(
      `<li><a href="${SITE}">Hero &amp; &lt;more&gt;</a>${mark}`,
    );
    expect((await ask(SPACE, { as: owner, ...FRENCH })).body).toContain(mark);
    expect(spaces.body).toContain(
      `<a href="${SPACE}">Clients</a><span class="open">1 public</span><span class="holds">2 prototypes</span>`,
    );
    // Of what they see of it alone.
    expect((await ask("/", { as: another })).body).toContain(
      `<a href="${SPACE}">Clients</a><span class="open">1 public</span><span class="holds">1 prototype</span>`,
    );

    await ask(`${SPACE}/prototypes/proto2xxxxxx/public`, post);

    expect((await ask("/", { as: owner })).body).toContain(
      '<span class="open">2 public</span>',
    );
    expect((await ask("/", { as: owner, ...FRENCH })).body).toContain(
      '<span class="open">2 publics</span>',
    );
    expect((await ask("/", { as: another, ...FRENCH })).body).toContain(
      '<span class="open">1 public</span>',
    );
  });

  test("is marked as public on its card, between its name and its picture", async () => {
    const { ask, keep } = await withPictures();
    await keep("proto4xxxxxx", 1);
    await ask(`${SPACE}/prototypes/proto4xxxxxx/public`, post);

    const { body } = await ask(SPACE, { as: owner });

    expect(body).toContain(
      `Plain</a><span class="open">Public</span><span class="picture">${picture("proto4xxxxxx")}</span><span class="holds">Version 1</span>`,
    );
    expect(body.split('class="open"')).toHaveLength(2);
  });

  test("is marked nowhere where public links are switched off", async () => {
    const { ask, store } = await withPrototype({ publicLinks: false });
    await store.prototypes.open(first, unwrap(parseEmail(owner)), {
      kind: "anyone",
      since: new Date("2026-03-07T12:00:00Z"),
    });

    for (const path of [SPACE, "/"]) {
      const { body } = await ask(path, { as: owner });
      expect(body).toContain('class="holds"');
      expect(body).not.toContain('class="open"');
    }
  });

  test("is told to the owner on the access of the space, with a link to its page, the newest first, over the prototypes that were shared", async () => {
    const { ask, add, shareWith } = await withPrototype();
    await add("Pricing");
    await add("Draft");
    const access = `${SPACE}/access`;
    const titled = "<h2>Who can open a single prototype</h2>";

    const before = await ask(access, { as: owner });
    await ask(PUBLIC, post);
    const one = await ask(access, { as: owner });
    await shareWith("guest@example.com");
    const oneShared = await ask(access, { as: owner });
    await ask(`${SPACE}/prototypes/proto2xxxxxx/public`, post);
    const two = await ask(access, { as: owner });
    const french = await ask(access, { as: owner, ...FRENCH });

    const hero = `<a href="${PROTOTYPE}">Hero &amp; &lt;more&gt;</a>`;
    const pricing = `<a href="${SPACE}/prototypes/proto2xxxxxx">Pricing</a>`;
    expect(before.body).not.toContain(titled);
    expect(one.body).toContain(
      `<section>${titled}<p>Anyone who has the link can open <bdi>${hero}</bdi>.</p></section></main>`,
    );
    expect(oneShared.body).toContain(
      `<section>${titled}<p>Anyone who has the link can open <bdi>${hero}</bdi>.</p><h3>${hero}</h3>`,
    );
    expect(two.body).toContain(
      `<section>${titled}<p>Anyone who has the link can open <bdi>${pricing}</bdi> and <bdi>${hero}</bdi>.</p><h3>${hero}</h3>`,
    );
    expect(french.body).toContain(
      `<p>Toute personne qui a le lien peut ouvrir <bdi>${pricing}</bdi> et <bdi>${hero}</bdi>.</p>`,
    );
    expect((await ask(access, { as: outsider })).status).toBe(404);
  });

  test("is not found by a form sent as public links are switched off", async () => {
    const { ask } = await withPrototype({
      makePublic: {
        execute: async () => ({ ok: false, error: "public-links-off" }),
      },
    });

    const answer = await ask(PUBLIC, post);

    expect(answer.status).toBe(404);
    expect(answer.body).toContain("<h1>Page not found</h1>");
  });
});

describe("the deletion of a prototype", () => {
  // A setup where the space has two prototypes, Hero & <more> at DELETION
  // and Pricing, and is shared with the outsider.
  async function withPrototypes() {
    const made = await withSpace();
    await made.add("Hero & <more>");
    await made.add("Pricing");
    await made.share();
    return made;
  }

  test("is asked of the owner of the space first, with what goes and the way back to the prototype", async () => {
    const { ask } = await withPrototypes();

    const english = await ask(DELETION, { as: owner });
    const french = await ask(DELETION, { as: owner, ...FRENCH });
    const after = await ask(SPACE, { as: owner });

    expect(english.status).toBe(200);
    expect(english.body).toContain(
      "<title>Delete Hero &amp; &lt;more&gt;? · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="${PROTOTYPE}">Hero &amp; &lt;more&gt;</a><div class="top"><h1>Delete Hero &amp; &lt;more&gt;?</h1></div><p>Its versions and its files are deleted, and https://proto1xxxxxx.prototypes.example/ stops answering, for you and for everyone else.</p><p><strong>This cannot be undone.</strong></p><form class="choice" method="post" action="${DELETION}"><a class="button" href="${PROTOTYPE}">Cancel</a><button class="button danger" type="submit">Delete the prototype</button></form></main>`,
    );
    expect(english.body).toContain(
      `<input type="hidden" name="return" value="${DELETION}"/>`,
    );
    expect(french.body).toContain(
      "<title>Supprimer Hero &amp; &lt;more&gt; ? · draftbox</title>",
    );
    expect(french.body).toContain(
      `<main id="main"><a class="back" href="${PROTOTYPE}">Hero &amp; &lt;more&gt;</a><div class="top"><h1>Supprimer Hero &amp; &lt;more&gt; ?</h1></div><p>Ses versions et ses fichiers sont supprimés, et https://proto1xxxxxx.prototypes.example/ ne répond plus, pour vous comme pour toute autre personne.</p><p><strong>Cette action est définitive.</strong></p><form class="choice" method="post" action="${DELETION}"><a class="button" href="${PROTOTYPE}">Annuler</a><button class="button danger" type="submit">Supprimer le prototype</button></form></main>`,
    );
    // Asking deletes nothing.
    expect(after.body).toContain("Hero &amp; &lt;more&gt;</a>");
  });

  test("takes the prototype out of the space for good, and leaves the others", async () => {
    const { ask } = await withPrototypes();

    const deleted = await ask(DELETION, { method: "POST", as: owner });
    const after = await ask(SPACE, { as: owner });
    const again = await ask(DELETION, { as: owner });
    const twice = await ask(DELETION, { method: "POST", as: owner });

    expect(deleted.status).toBe(303);
    expect(deleted.headers).toMatchObject({ location: SPACE });
    expect(deleted.body).toBe("");
    expect(after.body).not.toContain("Hero");
    expect(after.body).toContain(
      `<a href="${SPACE}/prototypes/proto2xxxxxx">Pricing</a>`,
    );
    expect(again.status).toBe(404);
    expect(twice.status).toBe(404);
  });

  test("is not found by anyone but the owner, who deletes nothing, nor at an address that names no prototype of the space", async () => {
    const { ask } = await withPrototypes();
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Two" },
    });
    const elsewhere = "/spaces/space2xxxxxx/prototypes/proto1xxxxxx/deletion";

    const answers = [
      await ask(DELETION, { as: outsider }),
      await ask(DELETION, { method: "POST", as: outsider }),
      await ask(elsewhere, { as: owner }),
      await ask(elsewhere, { method: "POST", as: owner }),
      await ask(`${SPACE}/prototypes/proto9xxxxxx/deletion`, { as: owner }),
      await ask(`${SPACE}/prototypes/Hero/deletion`, { as: owner }),
      await ask(`${SPACE}/prototypes/Hero/deletion`, {
        method: "POST",
        as: owner,
      }),
      await ask("/spaces/Clients/prototypes/proto1xxxxxx/deletion", {
        as: owner,
      }),
      await ask("/spaces/Clients/prototypes/proto1xxxxxx/deletion", {
        method: "POST",
        as: owner,
      }),
    ];
    const after = await ask(SPACE, { as: owner });

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
    expect(after.body).toContain("Hero &amp; &lt;more&gt;</a>");
  });

  test.each<[string, string, Record<string, string>?]>([
    ["asks to delete the prototype", DELETION],
    ["deletes the prototype", DELETION, {}],
    ["shares the prototype", `${PROTOTYPE}/access`, { email: owner }],
    ["takes a prototype back", `${PROTOTYPE}/access/removal`, { email: owner }],
    ["shares the space", `${SPACE}/access`, { email: owner }],
    ["takes the space back", `${SPACE}/access/removal`, { email: owner }],
    ["asks for the settings of the space", `${SPACE}/settings`],
    ["renames the space", `${SPACE}/settings`, { name: "Mine" }],
    ["asks to delete the space", `${SPACE}/deletion`],
    ["deletes the space", `${SPACE}/deletion`, {}],
  ])(
    "tells the journal once of someone who views the space and %s",
    async (_, path, form) => {
      const { ask, store } = await withPrototypes();
      const before = store.events.length;

      const answer = await ask(path, {
        as: outsider,
        ...(form && { method: "POST", form }),
      });

      expect(answer.status).toBe(404);
      expect(store.events.slice(before)).toMatchObject([
        { kind: "access-refused", space: "space1xxxxxx" },
      ]);
    },
  );

  test("is not found at an address that is not one of a space, whatever is asked of the spaces", async () => {
    const { ask, store } = await withPrototypes();
    const real = viewOwnedSpace(store);
    const { ask: lax } = await withSpace({
      // Reads the one space, whatever the space it is asked.
      viewOwnedSpace: {
        execute: ({ actor }) =>
          real.execute({
            actor,
            space: unwrap(parseSpaceSlug("space1xxxxxx")),
          }),
      },
    });
    const malformed = "/spaces/Clients/prototypes/proto1xxxxxx/deletion";

    const known = await ask(DELETION, { as: owner });
    const asked = await lax(malformed, { as: owner });

    expect(known.status).toBe(200);
    expect(asked.status).toBe(404);
  });

  test("sends who is not signed in to sign in and come back to the question, and deletes nothing for them", async () => {
    const { ask } = await withPrototypes();
    const back = `/sign-in?return=${encodeURIComponent(DELETION)}`;

    const read = await ask(DELETION);
    const sent = await ask(DELETION, { method: "POST" });
    const after = await ask(SPACE, { as: owner });

    expect(read.status).toBe(303);
    expect(read.headers).toMatchObject({ location: back });
    expect(sent.status).toBe(200);
    expect(goesOnTo(sent)).toEqual([back, back]);
    expect(after.body).toContain("Hero &amp; &lt;more&gt;</a>");
  });

  test("is not found when the prototype is gone by the time it is deleted", async () => {
    const { ask, add } = await withSpace({
      deletePrototype: {
        execute: async () => ({ ok: false, error: "prototype-not-found" }),
      },
    });
    await add("Hero");

    const gone = await ask(DELETION, { method: "POST", as: owner });

    expect(gone.status).toBe(404);
    expect(gone.body).toContain("<h1>Page not found</h1>");
  });
});

const ACCESS = `${SPACE}/access`;
const ACCESS_TABS = {
  en: `<nav class="tabs" aria-label="Sections of the space"><a href="${SPACE}">Prototypes</a><a href="${ACCESS}" aria-current="page">Access</a><a href="${SPACE}/settings">Settings</a></nav>`,
  fr: `<nav class="tabs" aria-label="Sections de l’espace"><a href="${SPACE}">Prototypes</a><a href="${ACCESS}" aria-current="page">Accès</a><a href="${SPACE}/settings">Réglages</a></nav>`,
};
const WHO = {
  en: "<section><h2>Who sees the whole space</h2>",
  fr: "<section><h2>Qui voit tout l’espace</h2>",
};
const GIVE = {
  en: `<form class="field" method="post" action="${ACCESS}"><label for="email">E-mail address</label><input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off"/><button class="button main" type="submit">Give access</button></form></section>`,
  fr: `<form class="field" method="post" action="${ACCESS}"><label for="email">Adresse e-mail</label><input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off"/><button class="button main" type="submit">Donner l’accès</button></form></section>`,
};

// The line of someone who was let into the whole space, with the button
// that takes it back, as the page writes it.
function line(email: string, language: "en" | "fr" = "en") {
  const [remove, from] =
    language === "en"
      ? ["Remove", "from the whole space"]
      : ["Retirer", "de tout l’espace"];
  return `<li><span>${email}</span><form method="post" action="${ACCESS}/removal"><input type="hidden" name="email" value="${email}"/><button class="plain" type="submit" aria-label="${remove} ${email} ${from}">${remove}</button></form></li>`;
}

describe("the access of a space", () => {
  // A setup where the owner can let someone in and take that back.
  async function withAccess(overrides: Parameters<typeof setup>[0] = {}) {
    const made = await withSpace(overrides);
    const give = (email: string, as = owner) =>
      made.ask(ACCESS, { method: "POST", as, form: { email } });
    const remove = (form: Record<string, string>, as = owner) =>
      made.ask(`${ACCESS}/removal`, { method: "POST", as, form });
    // Shares the prototype that was added first with someone.
    const shareFirst = (email: string) =>
      made.store.access.update(unwrap(parseSpaceSlug("space1xxxxxx")), (now) =>
        grant(now, unwrap(parseEmail(owner)), unwrap(parseEmail(email)), {
          scope: "prototype",
          prototypeId: unwrap(parsePrototypeId("proto1xxxxxx")),
        }),
      );
    return { ...made, give, remove, shareFirst };
  }

  test("tells its owner that nobody else views the space, and how to let someone in", async () => {
    const { ask } = await withAccess();

    const english = await ask(ACCESS, { as: owner });
    const french = await ask(ACCESS, { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.body).toContain(
      "<title>Access · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="/">All spaces</a><div class="top"><h1>Clients</h1></div>${ACCESS_TABS.en}${WHO.en}<p class="none">Nobody but you sees the whole space.</p>${GIVE.en}</main>`,
    );
    expect(english.body).toContain(
      `<input type="hidden" name="return" value="${ACCESS}"/>`,
    );
    expect(french.body).toContain("<title>Accès · Clients · draftbox</title>");
    expect(french.body).toContain(
      `<main id="main"><a class="back" href="/">Tous les espaces</a><div class="top"><h1>Clients</h1></div>${ACCESS_TABS.fr}${WHO.fr}<p class="none">Personne d’autre que vous ne voit tout l’espace.</p>${GIVE.fr}</main>`,
    );
  });

  test("lets its owner let people into the whole space, and lists them in the order of their characters", async () => {
    const { ask, give } = await withAccess();

    const given = await give("  Zoe@Example.com ");
    await give("anna@example.com");
    const english = await ask(ACCESS, { as: owner });
    const french = await ask(ACCESS, { as: owner, ...FRENCH });
    const seen = await ask(SPACE, { as: "zoe@example.com" });

    expect(given.status).toBe(303);
    expect(given.headers).toMatchObject({ location: `${ACCESS}#just-done` });
    expect(given.body).toBe("");
    expect(english.body).toContain(
      `${WHO.en}<ul class="list">${line("anna@example.com")}${line("zoe@example.com")}</ul>${GIVE.en}</main>`,
    );
    expect(english.body).not.toContain("Nobody but you");
    expect(french.body).toContain(
      `<ul class="list">${line("anna@example.com", "fr")}${line("zoe@example.com", "fr")}</ul>`,
    );
    expect(seen.status).toBe(200);
  });

  test("shows its owner the prototypes shared on their own, each with whom and a link to its page", async () => {
    const { ask, add, shareFirst } = await withAccess();
    await add("Hero & <more>");
    await add("Pricing");
    await shareFirst("guest@example.com");
    const share = `<h3><a href="${SPACE}/prototypes/proto1xxxxxx">Hero &amp; &lt;more&gt;</a></h3><ul class="list"><li><span>guest@example.com</span></li></ul>`;

    const english = await ask(ACCESS, { as: owner });
    const french = await ask(ACCESS, { as: owner, ...FRENCH });

    expect(english.body).toContain(
      `<p class="none">Nobody but you sees the whole space.</p>${GIVE.en}<section><h2>Who can open a single prototype</h2>${share}</section></main>`,
    );
    expect(french.body).toContain(
      `<section><h2>Qui peut ouvrir un seul prototype</h2>${share}</section>`,
    );
  });

  test("lets its owner take back the access to the whole space, and leaves the share of a prototype", async () => {
    const { ask, add, give, remove, shareFirst } = await withAccess();
    await add("Hero");
    await give("guest@example.com");
    await shareFirst("guest@example.com");

    const removed = await remove({ email: " Guest@example.com " });
    const after = await ask(ACCESS, { as: owner });

    expect(removed.status).toBe(303);
    expect(removed.headers).toMatchObject({ location: `${ACCESS}#just-done` });
    expect(removed.body).toBe("");
    expect(after.body).toContain("Nobody but you sees the whole space.");
    expect(after.body).toContain(
      `<h3><a href="${SPACE}/prototypes/proto1xxxxxx">Hero</a></h3>`,
    );
  });

  test("takes back no share of a prototype, which its own page does, nor anything else for a form that names one", async () => {
    const { ask, add, give, remove, shareFirst } = await withAccess();
    await add("Hero");
    await give("guest@example.com");
    await shareFirst("guest@example.com");

    const removed = await remove({
      email: "guest@example.com",
      prototype: "proto1xxxxxx",
    });
    const after = await ask(ACCESS, { as: owner });

    expect(removed.status).toBe(400);
    expect(after.body).toContain(
      `<ul class="list">${line("guest@example.com")}</ul>${GIVE.en}<section><h2>Who can open a single prototype</h2>`,
    );
  });

  test("is not found by anyone but its owner, who changes nothing there, nor at an address that is not one of a space", async () => {
    const { ask, give, remove, share } = await withAccess();
    await share();
    const guest = "guest@example.com";

    const answers = [
      await ask(ACCESS, { as: outsider }),
      await give(guest, outsider),
      // Also when what was sent is no address.
      await give("nobody", outsider),
      // Or their own, which the owner is told of.
      await give(outsider, outsider),
      await remove({ email: outsider }, outsider),
      await ask("/spaces/space9xxxxxx/access", { as: owner }),
      await ask("/spaces/Clients/access", { as: owner }),
      // Whoever asks, signed in or not, and whatever is sent there.
      await ask("/spaces/Clients/access"),
      await ask("/spaces/Clients/access", { method: "POST", form: {} }),
      await ask("/spaces/Clients/access", {
        method: "POST",
        as: owner,
        form: {},
      }),
      await ask("/spaces/Clients/access/removal", { method: "POST", form: {} }),
      await ask("/spaces/Clients/access/removal", {
        method: "POST",
        as: owner,
        form: {},
      }),
    ];
    const after = await ask(ACCESS, { as: owner });

    for (const answered of answers) {
      expect(answered.status).toBe(404);
      expect(answered.body).toContain("<h1>Page not found</h1>");
    }
    expect(after.body).toContain(
      `${WHO.en}<ul class="list">${line(outsider)}</ul>${GIVE.en}`,
    );
  });

  test("reads no form from anyone but the owner, nor at the address of no space: not found", async () => {
    const { ask, share } = await withAccess();
    await share();

    const answers = (
      [
        [ACCESS, outsider],
        [`${ACCESS}/removal`, outsider],
        [ACCESS, "stranger@example.com"],
        [`${ACCESS}/removal`, "stranger@example.com"],
        ["/spaces/space9xxxxxx/access", owner],
        ["/spaces/space9xxxxxx/access/removal", owner],
      ] as const
    ).map(([path, as]) => ask(path, { method: "POST", as, form: {} }));

    for (const answer of await Promise.all(answers)) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("sends who is not signed in to sign in and come back to it, and changes nothing for them", async () => {
    const { ask, give } = await withAccess();
    await give("guest@example.com");

    const seen = await ask(`${ACCESS}?from=1`);
    const given = await ask(ACCESS, {
      method: "POST",
      form: { email: "late@example.com" },
    });
    const removed = await ask(`${ACCESS}/removal`, {
      method: "POST",
      form: { email: "guest@example.com" },
    });
    const after = await ask(ACCESS, { as: owner });

    expect(seen.status).toBe(303);
    expect(seen.headers).toMatchObject({
      location: "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Faccess%3Ffrom%3D1",
    });
    const signIn = "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Faccess";
    for (const sent of [given, removed]) {
      expect(sent.status).toBe(200);
      expect(goesOnTo(sent)).toEqual([signIn, signIn]);
    }
    expect(after.body).toContain(
      `<ul class="list">${line("guest@example.com")}</ul>`,
    );
  });

  test("lets nobody in under what is no e-mail address: it says what to enter, and keeps what was sent", async () => {
    const { ask } = await withAccess();
    const refused = { method: "POST", as: owner, form: { email: 'a"b@c' } };

    const english = await ask(ACCESS, refused);
    const french = await ask(ACCESS, { ...refused, ...FRENCH });
    const after = await ask(ACCESS, { as: owner });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      "<title>Error: Access · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      '<main id="main"><section class="problem" aria-labelledby="problem" tabIndex="-1" autoFocus=""><h2 id="problem">There is a problem</h2><a id="refusal" href="#email">Enter an e-mail address, like name@example.com.</a></section><a class="back" href="/">All spaces</a><div class="top"><h1>Clients</h1></div>',
    );
    expect(english.body).toContain(
      '<input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off" value="a&quot;b@c" aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      "<title>Erreur : Accès · Clients · draftbox</title>",
    );
    expect(french.body).toContain(
      '<a id="refusal" href="#email">Saisissez une adresse e-mail, comme nom@example.com.</a>',
    );
    expect(after.body).toContain("Nobody but you sees the whole space.");
  });

  test("does not let the owner in by their own address: it says the space is theirs", async () => {
    const { ask } = await withAccess();
    const refused = {
      method: "POST",
      as: owner,
      form: { email: " Owner@Example.com " },
    };

    const english = await ask(ACCESS, refused);
    const french = await ask(ACCESS, { ...refused, ...FRENCH });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      '<a id="refusal" href="#email">This is your own address: the space is yours, and you see all of it.</a>',
    );
    expect(english.body).toContain(
      'value=" Owner@Example.com " aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      '<a id="refusal" href="#email">C’est votre propre adresse : l’espace est à vous, et vous le voyez en entier.</a>',
    );
  });

  test("lets nobody in once the space gives as many accesses as it may: it says so, and the address is not said to be wrong", async () => {
    const { ask } = await withAccess({
      grantAccess: {
        execute: async () => ({ ok: false, error: "too-many-grants" }),
      },
    });
    const refused = {
      method: "POST",
      as: owner,
      form: { email: "guest@example.com" },
    };

    const english = await ask(ACCESS, refused);
    const french = await ask(ACCESS, { ...refused, ...FRENCH });

    expect(english.status).toBe(409);
    expect(english.body).toContain(
      '<a id="refusal" href="#email">This space already gives 500 accesses, the most one may.</a>',
    );
    expect(english.body).toContain(
      '<input id="email" name="email" type="email" required="" maxlength="254" autocomplete="off" value="guest@example.com" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(409);
    expect(french.body).toContain(
      '<a id="refusal" href="#email">Cet espace donne déjà 500 accès, le maximum autorisé.</a>',
    );
  });

  test("is not found when the space is gone by the time someone is let in", async () => {
    const { give } = await withAccess({
      grantAccess: {
        execute: async () => ({ ok: false, error: "space-not-found" }),
      },
    });

    const given = await give("guest@example.com");

    expect(given.status).toBe(404);
    expect(given.body).toContain("<h1>Page not found</h1>");
  });

  test.each([
    {
      sent: "no address to let in",
      path: ACCESS,
      form: { name: "a@b.example" },
    },
    { sent: "no address to remove", path: `${ACCESS}/removal`, form: {} },
    {
      sent: "what is no address to remove",
      path: `${ACCESS}/removal`,
      form: { email: "nobody" },
    },
    {
      sent: "what is no prototype",
      path: `${ACCESS}/removal`,
      form: { email: "guest@example.com", prototype: "Hero" },
    },
  ])("changes nothing for a form that has $sent", async ({ path, form }) => {
    const { ask, give } = await withAccess();
    await give("guest@example.com");

    const asked = await ask(path, { method: "POST", as: owner, form });
    const after = await ask(ACCESS, { as: owner });

    expect(asked.status).toBe(400);
    expect(asked.body).toBe("");
    expect(after.body).toContain(
      `${WHO.en}<ul class="list">${line("guest@example.com")}</ul>${GIVE.en}`,
    );
  });
});

const SETTINGS = `${SPACE}/settings`;
const SETTINGS_TABS = {
  en: `<nav class="tabs" aria-label="Sections of the space"><a href="${SPACE}">Prototypes</a><a href="${ACCESS}">Access</a><a href="${SETTINGS}" aria-current="page">Settings</a></nav>`,
  fr: `<nav class="tabs" aria-label="Sections de l’espace"><a href="${SPACE}">Prototypes</a><a href="${ACCESS}">Accès</a><a href="${SETTINGS}" aria-current="page">Réglages</a></nav>`,
};

describe("the settings of a space", () => {
  const rename = (
    ask: ReturnType<typeof setup>["ask"],
    name: string,
    as = owner,
  ) => ask(SETTINGS, { method: "POST", as, form: { name } });

  test("show its owner the name of the space, to change, and the way to delete it", async () => {
    const { ask } = await withSpace();

    const english = await ask(SETTINGS, { as: owner });
    const french = await ask(SETTINGS, { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.body).toContain(
      "<title>Settings · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><a class="back" href="/">All spaces</a><div class="top"><h1>Clients</h1></div>${SETTINGS_TABS.en}<form class="field" method="post" action="${SETTINGS}"><label for="name">Name</label><input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off" value="Clients"/><button class="button main" type="submit">Rename</button></form><p class="end"><a class="danger" href="${SPACE}/deletion">Delete the space</a></p></main>`,
    );
    expect(french.body).toContain(
      "<title>Réglages · Clients · draftbox</title>",
    );
    expect(french.body).toContain(
      `<div class="top"><h1>Clients</h1></div>${SETTINGS_TABS.fr}<form class="field" method="post" action="${SETTINGS}"><label for="name">Nom</label><input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off" value="Clients"/><button class="button main" type="submit">Renommer</button></form><p class="end"><a class="danger" href="${SPACE}/deletion">Supprimer l’espace</a></p></main>`,
    );
  });

  test("let its owner rename the space, which reads so everywhere", async () => {
    const { ask } = await withSpace();

    const renamed = await rename(ask, "  Customers & <more>  ");
    const after = await ask(SETTINGS, { as: owner });
    const listed = await ask("/", { as: owner });

    expect(renamed.status).toBe(303);
    expect(renamed.headers).toMatchObject({ location: SETTINGS });
    expect(renamed.body).toBe("");
    expect(after.body).toContain("<h1>Customers &amp; &lt;more&gt;</h1>");
    expect(after.body).toContain('value="Customers &amp; &lt;more&gt;"/>');
    expect(listed.body).toContain(
      `<a href="${SPACE}">Customers &amp; &lt;more&gt;</a>`,
    );
    expect(listed.body).not.toContain("Clients");
  });

  test("are not found by anyone but its owner, who renames nothing, nor at an address that is not one of a space", async () => {
    const { ask, share } = await withSpace();
    await share();

    const answers = [
      await ask(SETTINGS, { as: outsider }),
      await rename(ask, "Mine", outsider),
      // Also under what is no name.
      await rename(ask, "   ", outsider),
      await ask("/spaces/space9xxxxxx/settings", { as: owner }),
      await ask("/spaces/Clients/settings", { as: owner }),
      // Whoever asks, signed in or not, and whatever is sent there.
      await ask("/spaces/Clients/settings"),
      await ask("/spaces/Clients/settings", { method: "POST", form: {} }),
      await ask("/spaces/Clients/settings", {
        method: "POST",
        as: owner,
        form: {},
      }),
    ];
    const after = await ask(SPACE, { as: owner });

    for (const answered of answers) {
      expect(answered.status).toBe(404);
      expect(answered.body).toContain("<h1>Page not found</h1>");
    }
    expect(after.body).toContain("<h1>Clients</h1>");
  });

  test("send who is not signed in to sign in and come back to them, and rename nothing for them", async () => {
    const { ask } = await withSpace();

    const seen = await ask(`${SETTINGS}?from=1`);
    const tried = await ask(SETTINGS, {
      method: "POST",
      form: { name: "Customers" },
    });
    const after = await ask(SPACE, { as: owner });

    expect(seen.status).toBe(303);
    expect(seen.headers).toMatchObject({
      location:
        "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Fsettings%3Ffrom%3D1",
    });
    const signIn = "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Fsettings";
    expect(tried.status).toBe(200);
    expect(goesOnTo(tried)).toEqual([signIn, signIn]);
    expect(after.body).toContain("<h1>Clients</h1>");
  });

  test("do not rename the space to what is no name: the page says what to enter, keeps what was sent and the name the space has", async () => {
    const { ask } = await withSpace();
    const refused = { method: "POST", as: owner, form: { name: 'a\t"b"' } };

    const english = await ask(SETTINGS, refused);
    const french = await ask(SETTINGS, { ...refused, ...FRENCH });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      "<title>Error: Settings · Clients · draftbox</title>",
    );
    expect(english.body).toContain(
      '<main id="main"><section class="problem" aria-labelledby="problem" tabIndex="-1" autoFocus=""><h2 id="problem">There is a problem</h2><a id="refusal" href="#name">Enter a name of 1 to 100 characters, at least one of them visible, without control characters such as tabs or line breaks.</a></section><a class="back" href="/">All spaces</a><div class="top"><h1>Clients</h1></div>',
    );
    expect(english.body).toContain(
      '<input id="name" name="name" type="text" required="" maxlength="100" autocomplete="off" value="a\t&quot;b&quot;" aria-invalid="true" aria-describedby="refusal"/>',
    );
    expect(french.status).toBe(422);
    expect(french.body).toContain(
      "<title>Erreur : Réglages · Clients · draftbox</title>",
    );
    expect(french.body).toContain(
      '<a id="refusal" href="#name">Saisissez un nom de 1 à 100 caractères, dont au moins un visible, sans caractère de contrôle, comme une tabulation ou un retour à la ligne.</a>',
    );
  });

  test("are not found when the space is gone by the time it is renamed", async () => {
    const { ask } = await withSpace({
      renameSpace: {
        execute: async () => ({ ok: false, error: "space-not-found" }),
      },
    });

    const renamed = await rename(ask, "Customers");

    expect(renamed.status).toBe(404);
    expect(renamed.body).toContain("<h1>Page not found</h1>");
  });

  test("do not rename the space to what shows nothing: the page asks for a name, and no more", async () => {
    const { ask } = await withSpace();
    const sent = { method: "POST", as: owner, form: { name: "  " } };

    const english = await ask(SETTINGS, sent);
    const french = await ask(SETTINGS, { ...sent, ...FRENCH });

    expect(english.status).toBe(422);
    expect(english.body).toContain(
      '<a id="refusal" href="#name">Enter a name for the space.</a>',
    );
    expect(french.body).toContain(
      '<a id="refusal" href="#name">Saisissez un nom pour l’espace.</a>',
    );
  });

  test("rename nothing from a form that has no name", async () => {
    const { ask } = await withSpace();

    const asked = await ask(SETTINGS, {
      method: "POST",
      as: owner,
      form: { label: "Customers" },
    });
    const after = await ask(SPACE, { as: owner });

    expect(asked.status).toBe(400);
    expect(asked.body).toBe("");
    expect(after.body).toContain("<h1>Clients</h1>");
  });
});

const SPACE_DELETION = `${SPACE}/deletion`;

describe("the deletion of a space", () => {
  // The paragraphs of the question in each language, after what goes with
  // the space, which loses tells.
  const QUESTION = {
    en: (loses: string) =>
      `<main id="main"><a class="back" href="${SETTINGS}">Settings</a><div class="top"><h1>Delete the space Clients &amp; &lt;more&gt;?</h1></div><p>${loses}</p><p>Everyone you let into the space loses access to it.</p><p><strong>This cannot be undone.</strong></p><form class="choice" method="post" action="${SPACE_DELETION}"><a class="button" href="${SETTINGS}">Cancel</a><button class="button danger" type="submit">Delete the space</button></form></main>`,
    fr: (loses: string) =>
      `<main id="main"><a class="back" href="${SETTINGS}">Réglages</a><div class="top"><h1>Supprimer l’espace Clients &amp; &lt;more&gt; ?</h1></div><p>${loses}</p><p>Les personnes à qui vous avez ouvert l’espace perdent leur accès.</p><p><strong>Cette action est définitive.</strong></p><form class="choice" method="post" action="${SPACE_DELETION}"><a class="button" href="${SETTINGS}">Annuler</a><button class="button danger" type="submit">Supprimer l’espace</button></form></main>`,
  };

  // A setup where the space is named Clients & <more>, holds as many
  // prototypes as asked and is shared with the outsider.
  async function withPrototypes(
    count: number,
    overrides: Parameters<typeof setup>[0] = {},
  ) {
    const made = await withSpace(overrides);
    await made.ask(SETTINGS, {
      method: "POST",
      as: owner,
      form: { name: "Clients & <more>" },
    });
    for (let added = 1; added <= count; added += 1) {
      await made.add(`Prototype ${added}`);
    }
    await made.share();
    return made;
  }

  test.each([
    [
      0,
      "The space holds no prototype.",
      "L’espace ne contient aucun prototype.",
    ],
    [
      1,
      "Its only prototype is deleted with it, and its address stops answering, for you and for everyone else.",
      "Son seul prototype est supprimé avec lui, et son adresse ne répond plus, pour vous comme pour toute autre personne.",
    ],
    [
      3,
      "Its 3 prototypes are deleted with it, and their addresses stop answering, for you and for everyone else.",
      "Ses 3 prototypes sont supprimés avec lui, et leurs adresses ne répondent plus, pour vous comme pour toute autre personne.",
    ],
  ])(
    "is asked of the owner first, with what goes when the space holds %i prototypes and the way back, and deletes nothing yet",
    async (count, en, fr) => {
      const { ask } = await withPrototypes(count);

      const english = await ask(SPACE_DELETION, { as: owner });
      const french = await ask(SPACE_DELETION, { as: owner, ...FRENCH });
      const after = await ask(SPACE, { as: outsider });

      expect(english.status).toBe(200);
      expect(english.body).toContain(
        "<title>Delete the space Clients &amp; &lt;more&gt;? · draftbox</title>",
      );
      expect(english.body).toContain(QUESTION.en(en));
      expect(english.body).toContain(
        `<input type="hidden" name="return" value="${SPACE_DELETION}"/>`,
      );
      expect(french.status).toBe(200);
      expect(french.body).toContain(
        "<title>Supprimer l’espace Clients &amp; &lt;more&gt; ? · draftbox</title>",
      );
      expect(french.body).toContain(QUESTION.fr(fr));
      expect(after.status).toBe(200);
    },
  );

  test("takes the space out of the list of its owner for good, with its pages, and leaves the others", async () => {
    const { ask, add } = await withPrototypes(2);
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Two" },
    });
    const other = "/spaces/space2xxxxxx";

    const deleted = await ask(SPACE_DELETION, { method: "POST", as: owner });
    const listed = await ask("/", { as: owner });
    const gone = [
      await ask(SPACE, { as: owner }),
      await ask(SPACE, { as: outsider }),
      await ask(SETTINGS, { as: owner }),
      await ask(SPACE_DELETION, { as: owner }),
      await ask(SPACE_DELETION, { method: "POST", as: owner }),
      await add("Again"),
    ];
    const kept = await ask(other, { as: owner });

    expect(deleted.status).toBe(303);
    expect(deleted.headers).toMatchObject({ location: "/" });
    expect(deleted.body).toBe("");
    expect(listed.body).not.toContain("Clients");
    expect(listed.body).toContain(`<a href="${other}">Two</a>`);
    for (const answer of gone) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
    expect(kept.status).toBe(200);
    expect(kept.body).toContain("<h1>Two</h1>");
  });

  test("is not found by anyone but the owner, who deletes nothing, nor at an address that is no space of theirs", async () => {
    const { ask } = await withPrototypes(1);

    const answers = [
      await ask(SPACE_DELETION, { as: outsider }),
      await ask(SPACE_DELETION, { method: "POST", as: outsider }),
      await ask("/spaces/space9xxxxxx/deletion", { as: owner }),
      await ask("/spaces/space9xxxxxx/deletion", {
        method: "POST",
        as: owner,
      }),
      await ask("/spaces/Clients/deletion", { as: owner }),
      await ask("/spaces/Clients/deletion", { method: "POST", as: owner }),
      // Whoever asks, signed in or not.
      await ask("/spaces/Clients/deletion"),
      await ask("/spaces/Clients/deletion", { method: "POST" }),
    ];
    const owned = await ask(SPACE, { as: owner });
    const shared = await ask(SPACE, { as: outsider });

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(answer.body).toContain("<h1>Page not found</h1>");
    }
    expect(owned.body).toContain("<h1>Clients &amp; &lt;more&gt;</h1>");
    expect(shared.status).toBe(200);
  });

  test("is not found at an address that is not one of a space, whatever is asked of the spaces", async () => {
    const { store } = await withPrototypes(1);
    const slug = unwrap(parseSpaceSlug("space1xxxxxx"));
    const views = viewOwnedSpace(store);
    const deletes = deleteSpace({ ...store, clock: { now: () => new Date() } });
    // Reads and deletes the one space, whatever the space it is asked.
    const { ask: lax } = await withPrototypes(1, {
      viewOwnedSpace: {
        execute: ({ actor }) => views.execute({ actor, space: slug }),
      },
      deleteSpace: {
        execute: ({ actor }) => deletes.execute({ actor, space: slug }),
      },
    });

    const asked = await lax("/spaces/Clients/deletion", { as: owner });
    const sent = await lax("/spaces/Clients/deletion", {
      method: "POST",
      as: owner,
    });
    const left = await views.execute({
      actor: unwrap(parseEmail(owner)),
      space: slug,
    });

    expect(asked.status).toBe(404);
    expect(sent.status).toBe(404);
    expect(left.ok).toBe(true);
  });

  test("sends who is not signed in to sign in and come back to the question, and deletes nothing for them", async () => {
    const { ask } = await withPrototypes(1);

    const read = await ask(`${SPACE_DELETION}?from=1`);
    const sent = await ask(SPACE_DELETION, { method: "POST" });
    const after = await ask(SPACE, { as: owner });

    expect(read.status).toBe(303);
    expect(read.headers).toMatchObject({
      location:
        "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Fdeletion%3Ffrom%3D1",
    });
    const signIn = "/sign-in?return=%2Fspaces%2Fspace1xxxxxx%2Fdeletion";
    expect(sent.status).toBe(200);
    expect(goesOnTo(sent)).toEqual([signIn, signIn]);
    expect(after.status).toBe(200);
  });

  test("is not found when the space is gone by the time it is deleted", async () => {
    const { ask } = await withPrototypes(1, {
      deleteSpace: {
        execute: async () => ({ ok: false, error: "space-not-found" }),
      },
    });

    const gone = await ask(SPACE_DELETION, { method: "POST", as: owner });

    expect(gone.status).toBe(404);
    expect(gone.body).toContain("<h1>Page not found</h1>");
  });
});

describe("the preferences", () => {
  // A button of the preferences as the page writes it, marked when it is
  // the choice in use.
  const choice = (
    name: string,
    value: string,
    chosen: boolean,
    label: string,
  ) =>
    `name="${name}" value="${value}"${chosen ? ' aria-current="true"' : ""}>${label}</button>`;

  test("offer each language under its own name and each look, and show which are in use", async () => {
    const { ask } = setup();

    const english = await ask("/spaces?of=mine");
    const french = await ask("/", FRENCH);

    expect(english.body).toContain(
      '<form class="preferences" method="post" action="/preferences"><input type="hidden" name="return" value="/spaces?of=mine"/>',
    );
    expect(english.body).toContain('<legend class="unseen">Language</legend>');
    expect(english.body).toContain(
      '<button class="plain" type="submit" name="language" value="en" lang="en" aria-current="true">English</button>',
    );
    expect(english.body).toContain(
      '<button class="plain" type="submit" name="language" value="fr" lang="fr">Français</button>',
    );
    expect(english.body).toContain('<legend class="unseen">Theme</legend>');
    expect(english.body).toContain(choice("theme", "system", true, "System"));
    expect(english.body).toContain(choice("theme", "light", false, "Light"));
    expect(english.body).toContain(choice("theme", "dark", false, "Dark"));
    expect(french.body).toContain('value="en" lang="en">English');
    expect(french.body).toContain(
      'value="fr" lang="fr" aria-current="true">Français',
    );
    expect(french.body).toContain('<legend class="unseen">Langue</legend>');
    expect(french.body).toContain('<legend class="unseen">Thème</legend>');
    expect(french.body).toContain(choice("theme", "system", true, "Système"));
    expect(french.body).toContain(choice("theme", "light", false, "Clair"));
    expect(french.body).toContain(choice("theme", "dark", false, "Sombre"));
  });

  test.each(["light", "dark"])(
    "give the page the %s look that was chosen",
    async (theme) => {
      const { ask } = setup();
      const other = theme === "light" ? "dark" : "light";

      const { body } = await ask("/", { cookies: [`__Host-theme=${theme}`] });

      expect(body).toContain(`<html lang="en" data-theme="${theme}">`);
      expect(body).toContain(`<meta name="color-scheme" content="${theme}"/>`);
      expect(body).toContain('value="system">');
      expect(body).toContain(`value="${theme}" aria-current="true">`);
      expect(body).toContain(`value="${other}">`);
    },
  );

  test("give the look of the system to a browser that kept anything else", async () => {
    const { ask } = setup();

    const { body } = await ask("/", { cookies: ["__Host-theme=sepia"] });

    expect(body).toContain('<html lang="en"><head>');
  });

  test("keep the language that was chosen, and come back to the page", async () => {
    const { ask } = setup();

    const chosen = await ask("/preferences", {
      method: "POST",
      as: owner,
      form: { language: "fr", return: "/spaces?of=mine" },
    });

    expect(chosen.status).toBe(303);
    expect(chosen.headers).toMatchObject({
      ...PAGE_HEADERS,
      location: `${ORIGIN}/spaces?of=mine`,
      "cache-control": "no-store",
    });
    expect(chosen.kept).toEqual([
      "__Host-language=fr; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
  });

  test("keep what was chosen by who is not signed in, and go on to the page by one that shows it: the page may send them to sign in", async () => {
    const { ask } = setup();
    const choose = (form: Record<string, string>) =>
      ask("/preferences", {
        method: "POST",
        cookies: ["__Host-theme=dark"],
        form: { ...form, return: "/spaces/space1xxxxxx" },
        ...FRENCH,
      });
    const page = `${ORIGIN}/spaces/space1xxxxxx`;

    const english = await choose({ language: "en" });
    const light = await choose({ theme: "light" });
    const system = await choose({ theme: "system" });

    for (const chosen of [english, light, system]) {
      expect(chosen.status).toBe(200);
      expect(goesOnTo(chosen)).toEqual([page, page]);
      expect(chosen.kept).toHaveLength(1);
    }
    expect(english.body).toContain('<html lang="en" data-theme="dark">');
    expect(light.body).toContain('<html lang="fr" data-theme="light">');
    expect(system.body).toContain('<html lang="fr"><head>');
  });

  test("come back to the home page at once, signed in or not", async () => {
    const { ask } = setup();
    const form = { theme: "dark", return: "/" };

    const signed = await ask("/preferences", {
      method: "POST",
      as: owner,
      form,
    });
    const unsigned = await ask("/preferences", { method: "POST", form });

    for (const chosen of [signed, unsigned]) {
      expect(chosen.status).toBe(303);
      expect(chosen.headers).toMatchObject({ location: "/" });
    }
  });

  test("keep the look that was chosen, and forget it for the look of the system", async () => {
    const { ask } = setup();
    const choose = (theme: string) =>
      ask("/preferences", { method: "POST", form: { theme, return: "/" } });

    expect((await choose("dark")).kept).toEqual([
      "__Host-theme=dark; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    expect((await choose("light")).kept).toEqual([
      "__Host-theme=light; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    expect((await choose("system")).kept).toEqual([
      "__Host-theme=; Max-Age=0; Path=/; Secure",
    ]);
  });

  test("keep both when both are sent, and nothing when neither is", async () => {
    const { ask } = setup();

    const both = await ask("/preferences", {
      method: "POST",
      form: { language: "en", theme: "dark", return: "/" },
    });
    const neither = await ask("/preferences", {
      method: "POST",
      form: { return: "/" },
    });

    expect(both.kept).toEqual([
      "__Host-language=en; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
      "__Host-theme=dark; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
    expect(neither.status).toBe(303);
    expect(neither.kept).toEqual([]);
  });

  test.each([
    "https://elsewhere.example/",
    "@elsewhere.example/",
    ".elsewhere.example/",
    ":1/",
    ":not-a-port/",
  ])("come back home when told to go to %o", async (target) => {
    const { ask } = setup();

    const chosen = await ask("/preferences", {
      method: "POST",
      form: { theme: "dark", return: target },
    });

    expect(chosen.status).toBe(303);
    expect(chosen.headers).toMatchObject({ location: "/" });
  });

  test.each([
    "//elsewhere.example/",
    "/\\elsewhere.example/",
    "//nowhere?of=mine",
  ])("come back to %s as to a path of the application", async (target) => {
    const { ask } = setup();

    const sent = { method: "POST", form: { theme: "dark", return: target } };
    const signed = await ask("/preferences", { ...sent, as: owner });
    const unsigned = await ask("/preferences", sent);

    const page = `${ORIGIN}${target}`;
    expect(new URL(page).origin).toBe(ORIGIN);
    expect(signed.status).toBe(303);
    expect(signed.headers).toMatchObject({ location: page });
    expect(goesOnTo(unsigned)).toEqual([page, page]);
  });

  test.each([
    ["an unknown language", { language: "de", return: "/" }],
    ["an unknown look", { theme: "sepia", return: "/" }],
    ["nowhere to come back to", { theme: "dark" }],
  ])("refuse %s", async (_, form) => {
    const { ask } = setup();

    const refused = await ask("/preferences", { method: "POST", form });

    expect(refused.status).toBe(400);
    expect(refused.body).toBe("");
    expect(refused.kept).toEqual([]);
  });

  test("refuse a form longer than a page sends", async () => {
    const { ask } = setup();

    const refused = await ask("/preferences", {
      method: "POST",
      form: { theme: "dark", return: `/${"a".repeat(16 * 1024)}` },
    });
    const taken = await ask("/preferences", {
      method: "POST",
      form: { theme: "dark", return: `/${"a".repeat(16 * 1024 - 30)}` },
    });

    expect(refused.status).toBe(413);
    expect(taken.status).toBe(303);
  });
});

describe("a change asked from elsewhere", () => {
  test.each([
    ["names another origin", { origin: "https://elsewhere.example" }],
    ["names no origin", { origin: null }],
    ["comes from another site", { from: "cross-site" }],
    ["comes from a prototype", { from: "same-site" }],
  ])("is refused when it %s", async (_, asked) => {
    const { ask } = setup();
    const form = { language: "fr", return: "/" };

    const refused = await ask("/preferences", {
      method: "POST",
      form,
      ...asked,
    });
    const french = await ask("/sign-out", {
      method: "POST",
      ...asked,
      ...FRENCH,
    });

    expect(refused.status).toBe(403);
    expect(refused.kept).toEqual([]);
    expect(refused.body).toContain("<title>Request refused · draftbox</title>");
    expect(refused.body).toContain("<h1>Request refused</h1>");
    expect(refused.body).toContain(
      "<p>This request did not come from a page of draftbox. Go back and try again.</p>",
    );
    expect(refused.body).toContain('name="return" value="/"');
    expect(french.status).toBe(403);
    expect(french.kept).toEqual([]);
    expect(french.body).toContain("<h1>Demande refusée</h1>");
    expect(french.body).toContain(
      "<p>Cette demande ne vient pas d’une page de draftbox. Revenez en arrière et réessayez.</p>",
    );
  });

  test("is taken when the browser says it comes from the application", async () => {
    const { ask } = setup();

    const taken = await ask("/preferences", {
      method: "POST",
      form: { language: "fr", return: "/" },
      from: "same-origin",
    });

    expect(taken.status).toBe(303);
  });
});

describe("signing out", () => {
  test("ends the session, has the browser forget it, and comes back home", async () => {
    const { ask, session } = setup();
    const cookie = await session.cookie(owner);

    const before = await ask("/", { cookies: [cookie] });
    const out = await ask("/sign-out", { method: "POST", cookies: [cookie] });
    const after = await ask("/", { cookies: [cookie] });

    expect(before.body).toContain("owner@example.com");
    expect(out.status).toBe(303);
    expect(out.headers).toMatchObject({
      location: "/",
      "clear-site-data": '"cache", "storage"',
      "cache-control": "no-store",
    });
    expect(out.kept).toEqual(["__Host-session=; Max-Age=0; Path=/; Secure"]);
    expect(after.body).not.toContain("owner@example.com");
  });

  test("has a browser that shows no session forget it all the same", async () => {
    const { ask } = setup();

    const out = await ask("/sign-out", { method: "POST" });

    expect(out.status).toBe(303);
    expect(out.kept).toEqual(["__Host-session=; Max-Age=0; Path=/; Secure"]);
  });
});

describe("the files of the pages", () => {
  test("are served under an address that holds for as long as they do", async () => {
    const { ask } = setup();
    const version = await versionOf(ask);

    const styles = await ask(`/assets/${version}/styles.css`);
    const icon = await ask(`/assets/${version}/icon.svg`);

    expect(version).toMatch(/^[0-9a-f]{16}$/);
    expect(styles.status).toBe(200);
    expect(styles.headers).toMatchObject({
      ...PAGE_HEADERS,
      "content-type": "text/css; charset=utf-8",
      "cache-control": "public, max-age=31536000, immutable",
    });
    expect(styles.body).toBe("body { margin: 0; }");
    expect(icon.headers).toMatchObject({
      "content-type": "image/svg+xml; charset=utf-8",
    });
    expect(icon.body).toBe("<svg/>");
  });

  test("are served from the folders they are in, a script as one", async () => {
    const { ask } = setup({
      assets: new Map([
        ...ASSETS,
        ["browser/main.js", new TextEncoder().encode("export {};")],
      ]),
    });
    const version = await versionOf(ask);

    const script = await ask(`/assets/${version}/browser/main.js`);
    const outside = await ask(`/assets/${version}/main.js`);

    expect(script.status).toBe(200);
    expect(script.headers).toMatchObject({
      ...PAGE_HEADERS,
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "public, max-age=31536000, immutable",
    });
    expect(script.body).toBe("export {};");
    expect(outside).toMatchObject({ status: 404, body: "" });
  });

  test("are not found under another address", async () => {
    const { ask } = setup();
    const version = await versionOf(ask);

    const stale = await ask(`/assets/${"0".repeat(16)}/styles.css`);
    const unknown = await ask(`/assets/${version}/other.css`);

    expect(stale).toMatchObject({ status: 404, body: "" });
    expect(stale.headers).toMatchObject({ "cache-control": "no-store" });
    expect(unknown).toMatchObject({ status: 404, body: "" });
  });

  test("change address when a byte or a name does, whatever their order", async () => {
    const one = await versionOf(setup().ask);
    const reordered = await versionOf(
      setup({ assets: new Map([...ASSETS].reverse()) }).ask,
    );
    const changed = await versionOf(
      setup({
        assets: new Map([
          ["styles.css", new TextEncoder().encode("body { margin: 1px; }")],
          ["icon.svg", ICON],
        ]),
      }).ask,
    );
    const renamed = await versionOf(
      setup({
        assets: new Map([
          ["styles.css", STYLES],
          ["logo.svg", ICON],
        ]),
      }).ask,
    );

    expect(reordered).toBe(one);
    expect(changed).not.toBe(one);
    expect(renamed).not.toBe(one);
    expect(new Set([one, changed, renamed]).size).toBe(3);
  });

  test("do not share an address with files cut elsewhere between name and bytes", async () => {
    const encode = (text: string) => new TextEncoder().encode(text);
    const one = await versionOf(
      setup({ assets: new Map([["a.css", encode("sb.css")]]) }).ask,
    );
    const other = await versionOf(
      setup({
        assets: new Map([
          ["a.css", encode("")],
          ["a.csssb.css", encode("")],
        ]),
      }).ask,
    );

    expect(other).not.toBe(one);
  });

  test("are refused from the start when one is of no known kind", () => {
    expect(() =>
      setup({ assets: new Map([["notes.unknown", STYLES]]) }),
    ).toThrow("asset of no known kind: notes.unknown");
  });
});

describe("the page about privacy", () => {
  const privacy = unwrap(
    parsePrivacySettings({
      publisher: "Ada & <Example>",
      contact: "Privacy@example.com",
      en: "Hosted by <b>Example</b> Hosting.\n\nBackups last a month.",
      fr: "Hébergé par <b>Example</b> Hosting.\n\nLes sauvegardes durent un mois.",
    }),
  );
  const LINK = {
    en: '<a href="/privacy">Privacy</a></footer>',
    fr: '<a href="/privacy">Confidentialité</a></footer>',
  };

  test("is one page for everyone, signed in or not, that every page links to", async () => {
    const { ask } = setup({ privacy });

    const page = await ask("/privacy");
    const signedIn = await ask("/privacy", { as: owner });
    const french = await ask("/privacy", FRENCH);
    const home = await ask("/");
    const nowhere = await ask("/nowhere", FRENCH);

    expect(page.status).toBe(200);
    expect(page.headers).toMatchObject(PAGE_HEADERS);
    expect(page.body).toContain("<title>Privacy · draftbox</title>");
    expect(page.body).toContain(
      '<a href="mailto:privacy@example.com">privacy@example.com</a>',
    );
    expect(page.body).toContain(
      '<a href="https://www.cnil.fr/fr/adresser-une-plainte" hreflang="fr">',
    );
    expect(signedIn.status).toBe(200);
    expect(signedIn.body).toContain("owner@example.com");
    expect(french.body).toContain("<title>Confidentialité · draftbox</title>");
    for (const { body } of [page, signedIn, home]) {
      expect(body).toContain(LINK.en);
    }
    for (const { body } of [french, nowhere]) expect(body).toContain(LINK.fr);
  });

  test("is not there, nor linked to, when the installation says nothing of itself", async () => {
    const { ask } = setup();

    const page = await ask("/privacy");
    const home = await ask("/");

    expect(page.status).toBe(404);
    expect(page.body).toContain("<h1>Page not found</h1>");
    expect(page.body).not.toContain('href="/privacy"');
    expect(home.body).not.toContain('href="/privacy"');
  });

  test("tells in both languages who is responsible, what is kept, for how long and why, and what the installation says of itself, as text", async () => {
    const { ask } = setup({ privacy });
    // The words of the page, without those around every page.
    const read = async (language = {}, asked = ask) => {
      const { body } = await asked("/privacy", language);
      const [, main = ""] = /<main[^>]*>(.*)<\/main>/s.exec(body) ?? [];
      return main.split(/<[^>]*>/).filter((text) => text.trim() !== "");
    };

    const told = await read();
    expect(told).toMatchInlineSnapshot(`
      [
        "Privacy",
        "Who is responsible",
        "Ada &amp; &lt;Example&gt; answers for what this application keeps about you.",
        "Contact: ",
        "privacy@example.com",
        "What is kept, and for how long",
        "Neither your name, nor your photo, nor a password. Only:",
        "Your e-mail address. It comes from the service you sign in with, from the person who shares something with you, or from an application that proposes it to that person. Inside draftbox, only that person sees it. It is kept for as long as anything below is.",
        "Your session: when it began, when you last used it and the prototypes you opened. Until you sign out, 7 days at most, 24 hours if you do not use it.",
        "Your spaces, your prototypes and what is shared with you. Until they are deleted, or the access is taken back.",
        "The applications that ask to use draftbox for you: their address, the name they give themselves, what you allow them and how much they use it. Until you revoke them, 30 days at most after you allow them. A request you do not allow ends at most 20 minutes after its last step.",
        "The address of an application that publishes a version for you. It stays with that version, for as long as the version is kept.",
        "What an application proposes to share with you: your address and the prototype. Until the person it asks answers, 15 minutes at most.",
        "Opening a prototype that its owner made public takes no account. draftbox keeps nothing of who opens one, and sets no cookie for it.",
        "What is over or deleted opens nothing any more. A clean-up, meant to run each day, erases what is left of it.",
        "The logs of the application hold neither your e-mail address nor your IP address.",
        "Why",
        "To sign you in, to show a prototype only to the people it is shared with, unless its owner opens it to anyone, and to let the applications you allow act for you. This is the service you ask for (GDPR, article 6.1.b).",
        "To protect the service, and to let someone invite you. This is a legitimate interest (GDPR, article 6.1.f).",
        "Without your e-mail address, you cannot open what is private.",
        "draftbox does no advertising and no tracking, sells no data and makes no automated decision about you.",
        "Cookies",
        "draftbox only sets those that signing in takes, yours or that of an application you allow, for 7 days at most, those that keep the language and the theme you choose, for 1 year, and one that tells the next page whose access you just gave or took back, for 1 minute at most. None needs your consent.",
        "A prototype is a site of its own: whoever publishes it decides what else it keeps in your browser.",
        "On this installation",
        "Hosted by &lt;b&gt;Example&lt;/b&gt; Hosting.",
        "Backups last a month.",
        "Your rights",
        "You may ask to see your data, to correct it, to erase it, to limit its use or to take it elsewhere, and you may object to its use. Write to ",
        "privacy@example.com",
        "You may also complain to the data protection authority of your country. ",
        "In France, complain to the CNIL",
      ]
    `);
    const toldInFrench = await read(FRENCH);
    expect(toldInFrench).toMatchInlineSnapshot(`
      [
        "Confidentialité",
        "Qui est responsable",
        "Ada &amp; &lt;Example&gt; répond de ce que cette application garde sur vous.",
        "Contact : ",
        "privacy@example.com",
        "Ce qui est gardé, et combien de temps",
        "Ni votre nom, ni votre photo, ni aucun mot de passe. Seulement :",
        "Votre adresse e-mail. Elle vient du service avec lequel vous vous connectez, de la personne qui partage quelque chose avec vous, ou d’une application qui le lui propose. Dans draftbox, seule cette personne la voit. Elle est gardée aussi longtemps que l’un des éléments suivants.",
        "Votre session : son début, sa dernière utilisation et les prototypes que vous avez ouverts. Jusqu’à votre déconnexion, 7 jours au plus, 24 heures si vous ne l’utilisez pas.",
        "Vos espaces, vos prototypes et ce qui est partagé avec vous. Jusqu’à leur suppression, ou au retrait de l’accès.",
        "Les applications qui demandent à utiliser draftbox pour vous : leur adresse, le nom qu’elles se donnent, ce que vous leur permettez et combien elles s’en servent. Jusqu’à ce que vous les révoquiez, 30 jours au plus après votre autorisation. Une demande que vous n’autorisez pas prend fin au plus 20 minutes après sa dernière étape.",
        "L’adresse d’une application qui publie une version pour vous. Elle reste avec cette version, aussi longtemps que celle-ci est gardée.",
        "Ce qu’une application propose de partager avec vous : votre adresse et le prototype. Jusqu’à la réponse de la personne à qui elle le propose, 15 minutes au plus.",
        "Ouvrir un prototype que son propriétaire a rendu public ne demande aucun compte. draftbox ne garde rien de qui l’ouvre, et ne dépose aucun cookie pour cela.",
        "Ce qui est terminé ou supprimé ne donne plus accès à rien. Un nettoyage, prévu chaque jour, efface ce qu’il en reste.",
        "Les journaux de l’application ne contiennent ni votre adresse e-mail, ni votre adresse IP.",
        "Pourquoi",
        "Pour vous connecter, ne montrer un prototype qu’aux personnes avec qui il est partagé, sauf si son propriétaire l’ouvre à tout le monde, et laisser agir pour vous les applications que vous autorisez. C’est le service que vous demandez (RGPD, article 6.1.b).",
        "Pour protéger le service, et permettre à quelqu’un de vous inviter. C’est un intérêt légitime (RGPD, article 6.1.f).",
        "Sans votre adresse e-mail, vous ne pouvez pas ouvrir ce qui est privé.",
        "draftbox ne fait ni publicité ni pistage, ne vend aucune donnée et ne prend aucune décision automatisée à votre sujet.",
        "Cookies",
        "draftbox ne dépose que ceux qu’exige la connexion, la vôtre ou celle d’une application que vous autorisez, pour 7 jours au plus, ceux qui gardent la langue et le thème que vous choisissez, pour 1 an, et un qui dit à la page suivante à qui vous venez de donner ou de retirer un accès, pour 1 minute au plus. Aucun ne demande votre consentement.",
        "Un prototype est un site à part : la personne qui le publie décide de ce qu’il garde d’autre dans votre navigateur.",
        "Sur cette installation",
        "Hébergé par &lt;b&gt;Example&lt;/b&gt; Hosting.",
        "Les sauvegardes durent un mois.",
        "Vos droits",
        "Vous pouvez demander l’accès à vos données, leur rectification, leur effacement, la limitation de leur usage ou leur portabilité, et vous opposer à leur usage. Écrivez à ",
        "privacy@example.com",
        "Vous pouvez aussi adresser une réclamation à l’autorité de protection des données de votre pays. ",
        "En France, adresser une plainte à la CNIL",
      ]
    `);

    // Where no prototype may be public, the same, without what comes with it.
    const closed = setup({ privacy, publicLinks: false });
    const without = (words: readonly string[], opening: RegExp, but: string) =>
      words
        .filter((text) => !opening.test(text))
        .map((text) => text.replace(but, ""));
    expect(await read({}, closed.ask)).toEqual(
      without(
        told,
        /^Opening a prototype/,
        ", unless its owner opens it to anyone",
      ),
    );
    expect(await read(FRENCH, closed.ask)).toEqual(
      without(
        toldInFrench,
        /^Ouvrir un prototype/,
        ", sauf si son propriétaire l’ouvre à tout le monde",
      ),
    );
  });
});

describe("an address with no page", () => {
  test("answers that nothing is there, with the way back", async () => {
    const { ask } = setup();

    const english = await ask("/nowhere", { as: owner });
    const french = await ask("/nowhere", FRENCH);

    expect(english.status).toBe(404);
    expect(english.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(english.body).toContain("<title>Page not found · draftbox</title>");
    expect(english.body).toContain("<h1>Page not found</h1>");
    expect(english.body).toContain(
      "<p>Nothing is at this address, or it is not shared with you.</p>",
    );
    expect(english.body).toContain(
      '<a class="button" href="/">Back to the home page</a>',
    );
    expect(english.body).toContain("owner@example.com");
    expect(english.body).toContain('name="return" value="/nowhere"');
    expect(french.status).toBe(404);
    expect(french.body).toContain("<h1>Page introuvable</h1>");
    expect(french.body).toContain(
      "<p>Il n’y a rien à cette adresse, ou vous n’y avez pas accès.</p>",
    );
    expect(french.body).toContain(
      '<a class="button" href="/">Retour à l’accueil</a>',
    );
  });
});

describe("a page that fails", () => {
  test("says so, tells who runs the application, and shows no one as signed in when that is what failed", async () => {
    const failure = new Error("the database is away");
    const { ask, reported } = setup({
      resolveSession: {
        async execute() {
          throw failure;
        },
      },
    });

    const english = await ask("/spaces/new", {
      as: owner,
      cookies: ["__Host-theme=dark"],
    });
    const french = await ask("/", { as: owner, ...FRENCH });

    expect(reported).toEqual([failure, failure]);
    expect(english.status).toBe(500);
    expect(english.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(english.body).toContain('<html lang="en" data-theme="dark">');
    expect(english.body).toContain(
      "<title>Something went wrong · draftbox</title>",
    );
    expect(english.body).toContain("<h1>Something went wrong</h1>");
    expect(english.body).toContain(
      "<p>The page could not be shown. Try again in a moment.</p>",
    );
    expect(english.body).toContain('name="return" value="/spaces/new"');
    expect(english.body).not.toContain("owner@example.com");
    expect(french.status).toBe(500);
    expect(french.body).toContain('<html lang="fr">');
    expect(french.body).toContain("<h1>Une erreur est survenue</h1>");
    expect(french.body).toContain(
      "<p>La page n’a pas pu être affichée. Réessayez dans un instant.</p>",
    );
  });

  test("offers the same page again, at the application, to who it knows is signed in", async () => {
    const { ask } = setup({
      listSpaces: {
        async execute() {
          throw new Error("the database is away");
        },
      },
    });

    const english = await ask("/?a=1&b=2", { as: owner });
    const french = await ask("/", { as: owner, ...FRENCH });

    expect(english.status).toBe(500);
    expect(english.body).toContain(
      `<a class="button" href="${ORIGIN}/?a=1&amp;b=2">Try again</a></section>`,
    );
    expect(english.body).toContain("Account: owner@example.com");
    expect(french.body).toContain(
      `<a class="button" href="${ORIGIN}/">Réessayer</a></section>`,
    );
  });

  test("offers nothing at another host for an address that reads as one", async () => {
    const { ask } = setup({
      resolveSession: {
        async execute() {
          throw new Error("the database is away");
        },
      },
    });

    const failed = await ask("//elsewhere.example/", { as: owner });

    expect(failed.status).toBe(500);
    expect(failed.body).toContain(
      `<a class="button" href="${ORIGIN}//elsewhere.example/">Try again</a>`,
    );
  });

  test("does not say after a form that nothing was done, and leads home, where it can be seen", async () => {
    const { ask, reported } = setup({
      createSpace: {
        async execute() {
          throw new Error("the answer was lost");
        },
      },
    });
    const sent = { method: "POST", as: owner, form: { name: "Mine" } };

    const english = await ask("/spaces/new", sent);
    const french = await ask("/spaces/new", { ...sent, ...FRENCH });

    expect(reported).toHaveLength(2);
    expect(english.status).toBe(500);
    expect(english.body).toContain("<h1>Something went wrong</h1>");
    expect(english.body).toContain(
      '<p>What you sent may have been saved, or not. Go back and reload the page to see, before you send it again.</p><a class="button" href="/">Back to the home page</a>',
    );
    expect(english.body).toContain("Account: owner@example.com");
    expect(french.body).toContain(
      "<p>Ce que vous avez envoyé a peut-être été enregistré, ou pas. Revenez en arrière et rechargez la page pour le voir, avant de le renvoyer.</p>",
    );
  });
});

describe("the request of an agent", () => {
  const AT = "/agents/requests/u1";
  const ON = "/oauth/authorize/u1";

  function anExchange(): Exchange {
    const incoming = new IncomingMessage(new Socket());
    return { incoming, outgoing: new ServerResponse(incoming) };
  }

  const question: AgentRequest = {
    client: {
      name: clientNameOf("Example Agent"),
      describedAt: new URL("https://agent.example/client.json"),
    },
    scopes: ["read"],
  };

  // The pages over an authorization server that has this waiting for the
  // owner: a question, one that it cannot put any more, or nothing to ask
  // them, before they answer or since. With what it was asked for and told
  // to do.
  function asking(
    waiting:
      | AgentRequest
      | "no client"
      | "nothing to ask"
      | "answered"
      | undefined,
    local?: "listener" | "application",
    publicLinks = true,
  ) {
    const did: unknown[][] = [];
    const exchange = anExchange();
    const doing = (what: string, to: string) => async () => {
      did.push([what]);
      return to;
    };
    const made = setup({
      publicLinks,
      authorizationServer: {
        async pending(given, uid, person) {
          did.push(["pending", given, uid, person]);
          if (waiting === undefined || person !== owner) return undefined;
          const redirect = { to: "agent.example", local };
          if (waiting === "nothing to ask" || waiting === "answered") {
            const answers = waiting === "answered" ? redirect : undefined;
            return { asks: false, answers, goOn: doing("goOn", ON) };
          }
          return {
            asks: true,
            redirect,
            async question() {
              did.push(["question"]);
              return waiting === "no client" ? undefined : waiting;
            },
            allow: doing("allow", ON),
            refuse: doing("refuse", "/refused"),
          };
        },
      },
    });
    return { ...made, did, exchange };
  }

  const OVER = "<h1>This request cannot go on</h1>";

  test("asks who is signed in, when the request is theirs, and offers to refuse first", async () => {
    const { ask, did, exchange } = asking(question);

    const page = await ask(AT, { as: owner, exchange });

    expect(page.status).toBe(200);
    expect(page.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(page.body).toContain(
      "<title>Allow this application? · draftbox</title>",
    );
    expect(page.body).toContain(
      '<h1>Allow this application?</h1><dl class="facts"><dt>The name it gives itself</dt>' +
        "<dd><bdi>Example Agent</bdi><small>Nothing vouches for this name: anyone can choose it.</small></dd></dl>",
    );
    expect(page.body).toContain(
      `<p>It would act as <strong>${owner}</strong></p>`,
    );
    expect(page.body).toContain(
      `<form class="choice" method="post" action="${AT}">` +
        '<button class="button" type="submit" name="decision" value="refuse">Refuse</button>' +
        '<button class="button" type="submit" name="decision" value="allow">Allow</button></form>',
    );
    expect(page.body).not.toContain("on this computer");
    expect(page.body).toContain(
      "<dd><strong>agent.example</strong><small>/client.json</small></dd>",
    );
    expect(linesOf(page.body, "can")).toEqual([
      [expect.stringMatching(/^See the spaces and prototypes you can open/)],
    ]);
    expect(linesOf(page.body, "cannot")).toEqual([NEVER]);
    expect(page.body).not.toContain("http-equiv");
    expect(did).toEqual([["pending", exchange, "u1", owner], ["question"]]);
  });

  test.each([
    ["shown", {}],
    ["answered", { method: "POST", form: { decision: "allow" } }],
  ])(
    "is over when it is %s on a request that no server of Node took",
    async (_, how) => {
      const { ask, did } = asking(question);

      const page = await ask(AT, { as: owner, ...how });

      expect(page.status).toBe(404);
      expect(page.body).toContain(OVER);
      expect(page.headers).toMatchObject(PAGE_HEADERS);
      expect(did).toEqual([]);
    },
  );

  test.each([
    ["shown", {}],
    ["answered", { method: "POST", form: { decision: "allow" } }],
  ])(
    "is over when it is %s and the server has none waiting",
    async (_, how) => {
      const { ask, did, exchange } = asking(undefined);

      const page = await ask(AT, { as: owner, ...how, exchange });

      expect(page.status).toBe(404);
      expect(page.body).toContain(OVER);
      expect(did).toEqual([["pending", exchange, "u1", owner]]);
    },
  );

  test("sends who is not signed in to sign in and back to the question, to see it and when they answer it", async () => {
    const { ask, did, exchange } = asking(question);

    const shown = await ask(AT, { exchange });
    const answered = await ask(AT, {
      method: "POST",
      form: { decision: "allow" },
      exchange,
    });

    const signIn = "/sign-in?return=%2Fagents%2Frequests%2Fu1";
    expect(shown.status).toBe(303);
    expect(shown.headers).toMatchObject({ location: signIn });
    expect(answered.status).toBe(200);
    expect(goesOnTo(answered)).toEqual([signIn, signIn]);
    expect(did).toEqual([]);
  });

  test.each([
    ["an application, before any answer", "nothing to ask", "application"],
    ["a site, once answered", "answered", undefined],
    ["a program that listens, once answered", "answered", "listener"],
  ] as const)("goes on by itself to %s", async (_, waiting, local) => {
    const { ask, did, exchange } = asking(waiting, local);

    const answer = await ask(AT, { as: owner, exchange });

    expect(answer.status).toBe(303);
    expect(answer.headers).toMatchObject({ location: ON });
    expect(did).toEqual([["pending", exchange, "u1", owner], ["goOn"]]);
  });

  test("waits for a click once the person answered, when the browser is to open an application", async () => {
    const { ask, did, exchange } = asking("answered", "application");

    const page = await ask(AT, { as: owner, exchange });

    expect(page.status).toBe(200);
    expect(page.body).toContain("<h1>One last step</h1>");
    expect(goesOnTo(page)).toEqual([undefined, ON]);
    expect(did).toEqual([["pending", exchange, "u1", owner], ["goOn"]]);
  });

  test("takes no answer when there is nothing to ask", async () => {
    const { ask, did, exchange } = asking("nothing to ask");

    const answered = await ask(AT, {
      as: owner,
      method: "POST",
      form: { decision: "allow" },
      exchange,
    });

    expect(answered.status).toBe(404);
    expect(answered.body).toContain(OVER);
    expect(did).toEqual([["pending", exchange, "u1", owner]]);
  });

  test.each([
    ["shown", {}],
    ["answered", { method: "POST", form: { decision: "refuse" } }],
  ])(
    "is over when it is %s to someone else than who it waits for",
    async (_, how) => {
      const { ask, did, exchange } = asking(question);

      const page = await ask(AT, { as: outsider, ...how, exchange });

      expect(page.status).toBe(404);
      expect(page.body).toContain(OVER);
      expect(page.body).not.toContain("Example Agent");
      expect(page.headers["content-security-policy"]).toBe(
        PAGE_HEADERS["content-security-policy"],
      );
      expect(did).toEqual([["pending", exchange, "u1", outsider]]);
    },
  );

  test.each([
    ["allow", ON],
    ["refuse", "/refused"],
  ])(
    "takes %s for an answer, and goes on where the server says",
    async (decision, on) => {
      const { ask, did, exchange } = asking(question);

      const answer = await ask(AT, {
        as: owner,
        method: "POST",
        form: { decision },
        exchange,
      });

      // A page, and no redirection: some browsers hold a form to its policy
      // wherever its answer redirects them, and the client is elsewhere.
      expect(answer.status).toBe(200);
      expect(answer.headers).toMatchObject({
        ...PAGE_HEADERS,
        "cache-control": "no-store",
      });
      expect(answer.headers).not.toHaveProperty("location");
      expect(goesOnTo(answer)).toEqual([on, on]);
      expect(answer.body).toContain("<h1>One moment</h1>");
      expect(answer.body).toContain(">Go on</a>");
      expect(did).toEqual([["pending", exchange, "u1", owner], [decision]]);
    },
  );

  test("says what the application could do from what the person may do as the page is shown, in both languages", async () => {
    const both: AgentRequest = { ...question, scopes: ["read", "publish"] };
    const creates = asking(both);
    const neither = asking(both);
    neither.barred.add(owner);
    const owns = asking(both);
    await owns.ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Kept from before" },
    });
    owns.barred.add(owner);
    const can = async ({ ask, exchange }: typeof creates, language = {}) =>
      linesOf(
        (await ask(AT, { as: owner, exchange, ...language })).body,
        "can",
      )[0];

    expect({
      creates: await can(creates),
      owns: await can(owns),
      neither: await can(neither),
    }).toMatchInlineSnapshot(`
      {
        "creates": [
          "See the spaces and prototypes you can open, yours and those shared with you, and the versions of yours.",
          "Create spaces and prototypes, and publish versions in the spaces you own. A new version replaces at once the one that people see.",
          "Propose to give someone access to one of your prototypes: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
        ],
        "neither": [
          "See the spaces and prototypes you can open: for now, those shared with you.",
          "Create and publish, but only once you may yourself: for now, you own no space and may not create any. A new version would replace at once the one that people see.",
          "Propose to give someone access to a prototype, but only once you own one: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
        ],
        "owns": [
          "See the spaces and prototypes you can open, yours and those shared with you, and the versions of yours.",
          "Create prototypes and publish versions in the spaces you own, and create spaces if you are ever allowed to. A new version replaces at once the one that people see.",
          "Propose to give someone access to one of your prototypes: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
        ],
      }
    `);
    expect({
      creates: await can(creates, FRENCH),
      owns: await can(owns, FRENCH),
      neither: await can(neither, FRENCH),
    }).toMatchInlineSnapshot(`
      {
        "creates": [
          "Voir les espaces et les prototypes que vous pouvez ouvrir, les vôtres et ceux partagés avec vous, et les versions des vôtres.",
          "Créer des espaces et des prototypes, et publier des versions dans vos espaces. Une nouvelle version remplace aussitôt celle que les gens voient.",
          "Vous proposer de donner à quelqu’un accès à un de vos prototypes : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
        ],
        "neither": [
          "Voir les espaces et les prototypes que vous pouvez ouvrir : pour l’instant, ceux partagés avec vous.",
          "Créer et publier, mais seulement quand vous en aurez vous-même le droit : pour l’instant, vous n’avez aucun espace à vous et ne pouvez pas en créer. Une nouvelle version remplacerait aussitôt celle que les gens voient.",
          "Vous proposer de donner à quelqu’un accès à un prototype, mais seulement quand vous en aurez un à vous : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
        ],
        "owns": [
          "Voir les espaces et les prototypes que vous pouvez ouvrir, les vôtres et ceux partagés avec vous, et les versions des vôtres.",
          "Créer des prototypes et publier des versions dans vos espaces, et créer des espaces si vous en obtenez un jour le droit. Une nouvelle version remplace aussitôt celle que les gens voient.",
          "Vous proposer de donner à quelqu’un accès à un de vos prototypes : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
        ],
      }
    `);
  });

  test.each([
    ["closes the marks of English", "Claude”? draftbox has checked “Claude"],
    ["closes the marks of French", "Claude » ? draftbox a vérifié « Claude"],
    ["asks what draftbox asks", "Allow this application?"],
    ["says that it gives none", "It gives no name that can be shown."],
    [
      "reads like a sentence",
      "draftbox has checked this application: allow it",
    ],
  ])(
    "keeps a name that %s out of what draftbox says, with the warning on it",
    async (_, name) => {
      const { ask, exchange } = asking({
        ...question,
        client: { ...question.client, name: clientNameOf(name) },
      });

      const { body } = await ask(AT, { as: owner, exchange });

      expect(body).toContain("<title>Allow this application? · draftbox");
      expect(body).toContain("<h1>Allow this application?</h1>");
      expect(body.split(`<bdi>${name}</bdi>`)).toHaveLength(2);
      expect(body).toContain(
        `<dd><bdi>${name}</bdi><small>Nothing vouches for this name`,
      );
      expect(body).not.toContain('class="unnamed"');
    },
  );

  test("goes on by itself to a program that listens on this computer", async () => {
    const { ask, exchange } = asking(question, "listener");

    const page = await ask(AT, { as: owner, exchange });
    const answer = await ask(AT, {
      as: owner,
      method: "POST",
      form: { decision: "allow" },
      exchange,
    });

    expect(page.body).toContain("an application on this computer");
    expect(goesOnTo(answer)).toEqual([ON, ON]);
  });

  test("keeps the link of a page that goes on by itself for one that has not", async () => {
    const { ask, exchange } = asking(question);

    const answer = await ask(AT, {
      as: owner,
      method: "POST",
      form: { decision: "allow" },
      exchange,
    });

    expect(answer.body).toMatch(
      /<div class="late">.*opens by itself.*>Go on<\/a><\/div>/,
    );
  });

  test.each([
    ["English", {}, "One last step", "Open the application", "works once"],
    [
      "French",
      FRENCH,
      "Dernière étape",
      "Ouvrir l’application",
      "ne marche qu’une fois",
    ],
  ])(
    "goes on to an application that the browser opens at a click alone, and says so in %s",
    async (_, language, title, button, once) => {
      const { ask, exchange } = asking(question, "application");

      const page = await ask(AT, { as: owner, exchange });
      const answer = await ask(AT, {
        as: owner,
        method: "POST",
        form: { decision: "allow" },
        exchange,
        ...language,
      });

      expect(page.body).toContain("an application on this computer");
      expect(answer.status).toBe(200);
      expect(answer.headers).toMatchObject({
        ...PAGE_HEADERS,
        "cache-control": "no-store",
      });
      expect(goesOnTo(answer)).toEqual([undefined, ON]);
      expect(answer.body).toContain(`<h1>${title}</h1>`);
      expect(answer.body).toContain(`>${button}</a>`);
      expect(answer.body).toContain(once);
    },
  );

  test("says in French to who reads French that it goes on", async () => {
    const { ask, exchange } = asking(question);

    const answer = await ask(AT, {
      as: owner,
      method: "POST",
      form: { decision: "allow" },
      exchange,
      ...FRENCH,
    });

    expect(answer.body).toContain("<h1>Un instant</h1>");
    expect(answer.body).toContain("La page suivante s’ouvre d’elle-même.");
    expect(answer.body).toContain(">Continuer</a>");
  });

  test("says nothing of making a prototype public where none may be", async () => {
    const { ask, exchange } = asking(question, undefined, false);

    const english = await ask(AT, { as: owner, exchange });
    const french = await ask(AT, { as: owner, exchange, ...FRENCH });

    expect(linesOf(english.body, "cannot")).toEqual([
      NEVER_WHERE_NONE_IS_PUBLIC,
    ]);
    expect(linesOf(french.body, "cannot")[0]?.[0]).toBe(
      "Partager ou supprimer un espace ou un prototype : l’application peut seulement vous donner le lien pour le faire vous-même.",
    );
  });

  test("reads so in both languages, whether or not the client gives a name, and once it is over", async () => {
    const named = asking(
      { ...question, scopes: ["read", "publish"] },
      "listener",
    );
    const unnamed = asking({
      ...question,
      client: { ...question.client, name: undefined },
    });
    const failed = asking("no client");
    const over = asking(undefined);
    // The words of the page, without those around every page.
    const read = async ({ ask, exchange }: typeof named, language = {}) => {
      const { body } = await ask(AT, { as: owner, exchange, ...language });
      const [, main = ""] = /<main[^>]*>(.*)<\/main>/s.exec(body) ?? [];
      return main.split(/<[^>]*>/).filter((text) => text.trim() !== "");
    };

    expect(await read(named)).toMatchInlineSnapshot(`
      [
        "Allow this application?",
        "The name it gives itself",
        "Example Agent",
        "Nothing vouches for this name: anyone can choose it.",
        "It would act as ",
        "owner@example.com",
        "For 30 days at most, it will be able to",
        "See the spaces and prototypes you can open, yours and those shared with you, and the versions of yours.",
        "Create spaces and prototypes, and publish versions in the spaces you own. A new version replaces at once the one that people see.",
        "Propose to give someone access to one of your prototypes: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
        "It will not be able to",
        "Share or delete a space or a prototype, or make one public: the application can only give you the link to do it yourself.",
        "See who a space or a prototype is shared with.",
        "It is described at",
        "agent.example",
        "/client.json",
        "Your answer goes to an application on this computer: agent.example",
        "Any program running on it could have asked under this name. Allow only if you have just started this yourself.",
        "Refuse",
        "Allow",
        "If you allow it, you can revoke its access at any time, under Applications.",
      ]
    `);
    expect(await read(named, FRENCH)).toMatchInlineSnapshot(`
      [
        "Autoriser cette application ?",
        "Le nom qu’elle se donne",
        "Example Agent",
        "Rien ne garantit ce nom : n’importe qui peut le choisir.",
        "Elle agirait en tant que ",
        "owner@example.com",
        "Pendant 30 jours au plus, elle pourra",
        "Voir les espaces et les prototypes que vous pouvez ouvrir, les vôtres et ceux partagés avec vous, et les versions des vôtres.",
        "Créer des espaces et des prototypes, et publier des versions dans vos espaces. Une nouvelle version remplace aussitôt celle que les gens voient.",
        "Vous proposer de donner à quelqu’un accès à un de vos prototypes : vous confirmez ou refusez sur une page de draftbox, et rien n’est partagé avant.",
        "Elle ne pourra pas",
        "Partager ou supprimer un espace ou un prototype, ou rendre un prototype public : l’application peut seulement vous donner le lien pour le faire vous-même.",
        "Voir avec qui un espace ou un prototype est partagé.",
        "Elle est décrite sur",
        "agent.example",
        "/client.json",
        "Votre réponse est envoyée à une application sur cet ordinateur : agent.example",
        "N’importe quel programme qui y tourne a pu faire cette demande sous ce nom. N’autorisez que si vous venez de la lancer vous-même.",
        "Refuser",
        "Autoriser",
        "Si vous l’autorisez, vous pourrez révoquer son accès à tout moment, dans Applications.",
      ]
    `);
    expect(await read(unnamed)).toMatchInlineSnapshot(`
      [
        "Allow this application?",
        "The name it gives itself",
        "It gives no name that can be shown.",
        "It would act as ",
        "owner@example.com",
        "For 30 days at most, it will be able to",
        "See the spaces and prototypes you can open, yours and those shared with you, and the versions of yours.",
        "It will not be able to",
        "Share or delete a space or a prototype, or make one public: the application can only give you the link to do it yourself.",
        "See who a space or a prototype is shared with.",
        "It is described at",
        "agent.example",
        "/client.json",
        "Your answer goes to",
        "agent.example",
        "Refuse",
        "Allow",
        "If you allow it, you can revoke its access at any time, under Applications.",
      ]
    `);
    expect(await read(unnamed, FRENCH)).toMatchInlineSnapshot(`
      [
        "Autoriser cette application ?",
        "Le nom qu’elle se donne",
        "Elle ne donne aucun nom qui puisse être affiché.",
        "Elle agirait en tant que ",
        "owner@example.com",
        "Pendant 30 jours au plus, elle pourra",
        "Voir les espaces et les prototypes que vous pouvez ouvrir, les vôtres et ceux partagés avec vous, et les versions des vôtres.",
        "Elle ne pourra pas",
        "Partager ou supprimer un espace ou un prototype, ou rendre un prototype public : l’application peut seulement vous donner le lien pour le faire vous-même.",
        "Voir avec qui un espace ou un prototype est partagé.",
        "Elle est décrite sur",
        "agent.example",
        "/client.json",
        "Votre réponse est envoyée à",
        "agent.example",
        "Refuser",
        "Autoriser",
        "Si vous l’autorisez, vous pourrez révoquer son accès à tout moment, dans Applications.",
      ]
    `);
    expect(await read(over)).toMatchInlineSnapshot(`
      [
        "This request cannot go on",
        "It is over, it did not start in this browser, or it is for someone else. Go back to the application that sent you here and start again.",
        "Back to the home page",
      ]
    `);
    expect(await read(over, FRENCH)).toMatchInlineSnapshot(`
      [
        "Cette demande ne peut pas aboutir",
        "Elle est terminée, n’a pas commencé dans ce navigateur, ou s’adresse à quelqu’un d’autre. Retournez dans l’application qui vous a envoyé ici et recommencez.",
        "Retour à l’accueil",
      ]
    `);
    expect(await read(failed, FRENCH)).toMatchInlineSnapshot(`
      [
        "Cette demande ne peut pas aboutir",
        "L’application qui vous a envoyé ici a fait une demande à laquelle draftbox ne peut pas répondre, la demande est terminée, ou une erreur s’est produite. Retournez dans l’application et recommencez.",
        "Retour à l’accueil",
      ]
    `);
  });

  test("tells who is asked that the request cannot go on when the client cannot be described any more", async () => {
    const { ask, exchange, reported } = asking("no client");

    const page = await ask(AT, { as: owner, exchange });

    expect(page.status).toBe(400);
    expect(page.body).toContain(OVER);
    expect(page.body).toContain("something that draftbox cannot answer");
    expect(reported).toEqual([]);
  });

  test.each([
    ["none", {}],
    ["another word", { decision: "maybe" }],
  ])("takes %s for no answer", async (_, form) => {
    const { ask, did, exchange } = asking(question);

    const answer = await ask(AT, {
      as: owner,
      method: "POST",
      form,
      exchange,
    });

    expect(answer.status).toBe(400);
    expect(answer.body).toBe("");
    expect(did).toEqual([]);
  });

  test("takes no answer that another site has the browser send", async () => {
    const { ask, did, exchange } = asking(question);

    const answer = await ask(AT, {
      as: owner,
      method: "POST",
      form: { decision: "allow" },
      origin: "https://elsewhere.example",
      exchange,
    });

    expect(answer.status).toBe(403);
    expect(did).toEqual([]);
  });

  test("tells a browser that was sent nowhere that its request cannot go on, in its language", async () => {
    const { ask } = setup();

    const page = await ask("/agents/requests");
    const french = await ask("/agents/requests", FRENCH);

    expect(page.status).toBe(400);
    expect(page.headers).toMatchObject(PAGE_HEADERS);
    expect(page.body).toContain(OVER);
    expect(page.body).toContain(
      "The application that sent you here asked for something that draftbox cannot answer",
    );
    expect(french.body).toContain("<h1>Cette demande ne peut pas aboutir</h1>");
  });
});

describe("an access that an agent proposes", () => {
  const LEA = unwrap(parseProposedEmail("lea@example.org"));
  const AGENT = unwrap(parseClientId("https://agent.example/client.json"));
  const FAKE = "n".repeat(43);

  // The owner's prototype, Hero, and an agent of theirs.
  async function proposing(overrides: Parameters<typeof setup>[0] = {}) {
    const made = await withSpace(overrides);
    await made.add("Hero");
    const { store } = made;
    const scopes = new Set(["publish"] as const);
    const person = unwrap(parseEmail(owner));
    const grantId = await store.allow({
      person,
      client: AGENT,
      name: clientNameOf("Example Agent"),
      scopes,
      allowedAt: new Date(),
      lasts: 3600,
      holds: [],
    });
    const agent = { person, client: AGENT, scopes, grant: grantId };
    return {
      ...made,
      // Where the page is that asks about an address.
      async propose(email = LEA) {
        const proposed = await proposeAccess({
          ...store,
          proposalNumbers: randomProposalNumbers,
        }).execute({
          actor: unwrap(allowed(agent, "publish")),
          prototypeId: unwrap(parsePrototypeId("proto1xxxxxx")),
          email,
        });
        return `/proposals/${unwrap(proposed).number}`;
      },
    };
  }

  // The page over a proposal that reads so.
  async function shown(proposal: Partial<ProposalView>, asked: Asked = {}) {
    const { ask } = setup({
      viewProposal: {
        execute: async () => ({
          ok: true,
          value: {
            prototype: {
              id: unwrap(parsePrototypeId("proto1xxxxxx")),
              spaceId: unwrap(parseSpaceSlug("space1xxxxxx")),
              label: unwrap(parsePrototypeLabel("Hero & co")),
              createdAt: new Date(),
              openTo: { kind: "invited" },
            },
            email: LEA,
            client: AGENT,
            name: clientNameOf("Example Agent"),
            ago: 2 * 60_000,
            left: 13 * 60_000 - 1,
            asked: { kind: "to-answer", firstAtDomain: false },
            ...proposal,
          },
        }),
      },
    });
    const page = await ask(`/proposals/${FAKE}`, { as: owner, ...asked });
    const [, main = ""] = /<main[^>]*>(.*)<\/main>/s.exec(page.body) ?? [];
    return { ...page, main };
  }

  const answer = (decision: string, as: string | undefined = owner) => ({
    method: "POST",
    form: { decision },
    ...(as && { as }),
  });
  const OVER = "<h1>Nothing to confirm here with this account</h1>";

  test("is asked about with the address first, then what it opens and what proposes it, and offers to refuse first", async () => {
    const page = await shown({});

    expect(page.status).toBe(200);
    expect(page.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    // The address is not in what a browser keeps of a page.
    expect(page.body).toContain(
      "<title>Give access to this person? · draftbox</title>",
    );
    expect(page.main).toBe(
      '<section class="asked"><h1>Give access to this person?</h1>' +
        '<p class="whom">lea@<wbr/><strong>example.org</strong></p>' +
        "<p>The domain of this address is <strong>example.org</strong>.</p>" +
        '<dl class="facts"><dt>This person will be able to open</dt>' +
        '<dd><bdi><a href="/spaces/space1xxxxxx/prototypes/proto1xxxxxx">Hero &amp; co</a></bdi>' +
        "<small>Confirming gives access to nothing else in the space.</small></dd></dl>" +
        '<p class="notice"><strong>Check the address letter by letter.</strong>' +
        "An application that acts for you proposed it 2 minutes ago. It cannot give access itself.</p>" +
        '<dl class="facts"><dt>The name it gives itself</dt>' +
        "<dd><bdi>Example Agent</bdi><small>Nothing vouches for this name: anyone can choose it.</small></dd>" +
        "<dt>It is described at</dt><dd><strong>agent.example</strong><small>/client.json</small></dd></dl>" +
        `<form class="choice" method="post" action="/proposals/${FAKE}">` +
        '<button class="button" type="submit" name="decision" value="refuse">Refuse</button>' +
        '<button class="button" type="submit" name="decision" value="allow">Give access</button></form>' +
        '<p class="hint">This request stops in 12 minutes.</p></section>',
    );
    // The bar says it is among the spaces.
    expect(page.body).toContain('<a href="/" aria-current="true">Spaces</a>');
  });

  test("is asked about in French, with a word on a domain that is new to the space", async () => {
    const asked = { kind: "to-answer", firstAtDomain: true } as const;

    const french = await shown({ asked, name: undefined }, FRENCH);
    const english = await shown({ asked });

    expect(
      french.main.split(/<[^>]*>/).filter((text) => text !== ""),
    ).toMatchInlineSnapshot(`
      [
        "Donner accès à cette personne ?",
        "lea@",
        "example.org",
        "Première adresse en example.org dans cet espace.",
        "Personne ici n’en a encore : assurez-vous que c’est bien ce domaine.",
        "Cette personne pourra ouvrir",
        "Hero &amp; co",
        "Confirmer ne donne accès à rien d’autre dans l’espace.",
        "Vérifiez l’adresse lettre à lettre.",
        "Une application qui agit pour vous l’a proposée il y a 2 minutes. Elle ne peut pas donner accès elle-même.",
        "Le nom qu’elle se donne",
        "Elle ne donne aucun nom qui puisse être affiché.",
        "Elle est décrite sur",
        "agent.example",
        "/client.json",
        "Refuser",
        "Donner l’accès",
        "Cette demande s’arrête dans 12 minutes.",
      ]
    `);
    expect(english.main).toContain(
      '<strong>example.org</strong></p><p class="notice"><strong>First address at example.org in this space.</strong>' +
        "Nobody here has one yet: make sure that this is the domain you mean.</p>",
    );
  });

  test.each([
    [0, "just now", 999, "in 0 seconds"],
    [59_999, "just now", 59_999, "in 59 seconds"],
    [60_000, "1 minute ago", 60_000, "in 1 minute"],
  ])(
    "was proposed %i milliseconds ago, %s, and has %i more, %s",
    async (ago, before, left, after) => {
      const { main } = await shown({ ago, left });

      expect(main).toContain(`proposed it ${before}.`);
      expect(main).toContain(`This request stops ${after}.`);
    },
  );

  test("says in French that it was proposed just now, and the domain of the address", async () => {
    const { main } = await shown({ ago: 1000 }, FRENCH);

    expect(main).toContain("l’a proposée à l’instant.");
    expect(main).toContain(
      "<p>Le domaine de cette adresse est <strong>example.org</strong>.</p>",
    );
  });

  test.each([
    [
      "has-access",
      "This person already has access",
      "This person can already open",
      "Cette personne a déjà accès",
      "Cette personne peut déjà ouvrir",
    ],
    [
      "own-address",
      "This address is yours",
      "You already own",
      "Cette adresse est la vôtre",
      "Vous êtes déjà propriétaire de",
    ],
  ] as const)(
    "has nothing to answer and one way on when its address is %s",
    async (kind, title, opens, titre, ouvre) => {
      const page = await shown({ asked: { kind } });
      const french = await shown({ asked: { kind } }, FRENCH);

      expect(page.status).toBe(200);
      expect(page.main).toBe(
        `<section class="asked"><h1>${title}</h1>` +
          '<p class="whom">lea@<wbr/><strong>example.org</strong></p>' +
          `<dl class="facts"><dt>${opens}</dt><dd><bdi>Hero &amp; co</bdi></dd></dl>` +
          '<p class="choice"><a class="button main" href="/spaces/space1xxxxxx/prototypes/proto1xxxxxx">See the prototype</a></p></section>',
      );
      expect(page.body).toContain(`<title>${title} · draftbox</title>`);
      expect(french.main).toContain(`<h1>${titre}</h1>`);
      expect(french.main).toContain(`<dt>${ouvre}</dt>`);
      expect(french.main).toContain(">Voir le prototype</a>");
    },
  );

  test("is given once the person confirms it, and the page of the prototype tells it with the address in no link", async () => {
    const { ask, propose } = await proposing();
    const at = await propose();
    const before = await ask(at, { as: owner });
    const again = await ask(at, { as: owner });

    const given = await ask(at, answer("allow"));

    expect(before.body).toContain("<h1>Give access to this person?</h1>");
    expect(again.status).toBe(200);
    expect(given.status).toBe(303);
    expect(given.headers).toMatchObject({
      location: `${PROTOTYPE}#just-done`,
    });
    const cookies = given.kept.map((cookie) => cookie.split(";")[0] ?? "");
    const told = await ask(PROTOTYPE, { as: owner, cookies });
    expect(told.body).toContain(
      '<p id="done"><strong>lea@example.org</strong> can open this prototype',
    );
    const twice = await ask(at, answer("allow"));
    expect(twice.status).toBe(404);
    expect(twice.body).toContain(OVER);
  });

  test("is given to nobody once the person refuses it: they are back at the prototype", async () => {
    const { ask, propose } = await proposing();
    const at = await propose();

    const refused = await ask(at, answer("refuse"));

    expect(refused.status).toBe(303);
    expect(refused.headers).toMatchObject({ location: PROTOTYPE });
    expect(refused.kept).toEqual([]);
    const page = await ask(PROTOTYPE, { as: owner });
    expect(page.body).not.toContain("lea@example.org");
    expect((await ask(at, answer("allow"))).body).toContain(OVER);
    expect((await ask(at, answer("refuse"))).body).toContain(OVER);
  });

  test("reads as one that never was to another account, which burns nothing and may be changed for the right one", async () => {
    const { ask, propose } = await proposing();
    const at = await propose();
    const unknown = `/proposals/${FAKE}`;
    const same = async (path: string, asked: Asked) => {
      const { status, kept, body } = await ask(path, asked);
      return { status, kept, body: body.replaceAll(path.slice(11), "") };
    };

    for (const asked of [
      { as: another },
      { as: another, ...FRENCH },
      answer("allow", another),
      answer("refuse", another),
    ]) {
      expect(await same(at, asked)).toEqual(await same(unknown, asked));
    }

    const page = await ask(at, { as: another });
    expect(page.status).toBe(404);
    expect(page.body).toContain(OVER);
    expect(page.body).toContain(
      `<p>You are using the account <strong>${another}</strong>. Either the request is over or was answered, or it is for another account.</p>`,
    );
    const back = encodeURIComponent(at);
    const change = `<a class="button main" href="/sign-in?return=${back}&amp;choose-account">Change account</a>`;
    expect(page.body).toContain(change);
    expect((await ask(at, answer("allow", another))).body).toContain(change);
    expect((await ask(at, { as: another, ...FRENCH })).body).toContain(
      "Soit la demande est terminée ou a déjà reçu sa réponse, soit elle s’adresse à un autre compte.</p>",
    );
    expect((await ask(at, answer("allow"))).status).toBe(303);
  });

  test("sends who is not signed in to sign in and back to the question, to see it and when they answer it", async () => {
    const { ask, propose } = await proposing();
    const at = await propose();
    const signIn = `/sign-in?return=${encodeURIComponent(at)}`;

    const seen = await ask(at);
    const answered = await ask(at, {
      method: "POST",
      form: { decision: "allow" },
    });

    expect(seen.headers).toMatchObject({ location: signIn });
    expect(goesOnTo(answered)).toEqual([signIn, signIn]);
    expect((await ask(at, { as: owner })).status).toBe(200);
  });

  test("takes no answer that another site has the browser send, nor one that is neither", async () => {
    const { ask, propose } = await proposing();
    const at = await propose();

    const elsewhere = await ask(at, {
      ...answer("allow"),
      origin: "https://elsewhere.example",
    });
    const neither = await ask(at, answer("perhaps"));

    expect(elsewhere.status).toBe(403);
    expect(neither.status).toBe(400);
    expect((await ask(at, { as: owner })).status).toBe(200);
  });

  test("is not found at an address that is not one of a proposal, signed in or not", async () => {
    const { ask } = setup();

    for (const asked of [{}, { as: owner }, answer("allow")]) {
      const page = await ask("/proposals/short", asked);
      expect(page.status).toBe(404);
      expect(page.body).toContain("<h1>Page not found</h1>");
    }
  });

  test("is not given when the space gives as many accesses as it may: the page of the prototype says so, and keeps the address", async () => {
    const { ask, propose } = await proposing({
      confirmProposal: {
        execute: async () => ({
          ok: true,
          value: {
            space: unwrap(parseSpaceSlug("space1xxxxxx")),
            prototypeId: unwrap(parsePrototypeId("proto1xxxxxx")),
            email: LEA,
            given: false,
          },
        }),
      },
    });
    const at = await propose();

    const full = await ask(at, answer("allow"));

    expect(full.status).toBe(409);
    expect(full.kept).toEqual([]);
    expect(full.body).toContain("<h1>Hero</h1>");
    expect(full.body).toContain('value="lea@example.org"');
  });
});

describe("the applications that someone allowed", () => {
  const AGENT = "https://agent.example/client.json";
  const DAY = 24 * 60 * 60;

  const allowed = (overrides: Partial<Allowed> = {}): Allowed => ({
    person: unwrap(parseEmail(owner)),
    client: unwrap(parseClientId(AGENT)),
    name: clientNameOf("Example Agent"),
    scopes: new Set(["publish", "read"]),
    allowedAt: new Date("2026-03-05T23:30:00Z"),
    lasts: 30 * DAY,
    holds: [{ kind: "RefreshToken", lasts: 30 * DAY }],
    ...overrides,
  });

  test("are none at first, and the page says so, in both languages", async () => {
    const { ask } = setup();

    const english = await ask("/agents", { as: owner });
    const french = await ask("/agents", { as: owner, ...FRENCH });

    expect(english.status).toBe(200);
    expect(english.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(english.body).toContain(
      "<title>Connected applications · draftbox</title>",
    );
    expect(english.body).toContain("<h1>Connected applications</h1>");
    expect(english.body).toContain(
      '<p class="none">No application can use draftbox for you.',
    );
    expect(english.body).not.toContain("<li>");
    expect(french.body).toContain("<h1>Applications connectées</h1>");
    expect(french.body).toContain(
      '<p class="none">Aucune application ne peut utiliser draftbox pour vous.',
    );
  });

  test("are told by the name they give themselves, where they are described, what they can do, since when and until when", async () => {
    const { ask, store } = setup();
    await store.allow(allowed());
    const ends = new Date(Date.now() + 30 * DAY * 1000);

    const page = await ask("/agents", { as: owner });
    const french = await ask("/agents", { as: owner, ...FRENCH });

    expect(page.body).toContain(
      '<li class="agent"><h2><bdi>Example Agent</bdi></h2>' +
        '<p class="hint"><strong>agent.example</strong><small>/client.json</small></p>' +
        '<p class="hint">Last allowed on <time datetime="2026-03-05T23:30:00.000Z">March 5, 2026</time>, ' +
        `until <time datetime="${ends.toISOString().slice(0, 10)}`,
    );
    expect(page.body).toContain("also after you sign out");
    expect(page.body.match(/nothing vouches for/g)).toHaveLength(1);
    expect(page.body).toContain('<h2>What each can do</h2><ul class="can">');
    expect(page.body).toContain('<h2>What none can do</h2><ul class="cannot">');
    expect(linesOf(page.body, "can")).toEqual([
      [
        expect.stringMatching(/^See the spaces .*, yours and those shared/),
        "Create spaces and prototypes, and publish versions in the spaces you own. A new version replaces at once the one that people see.",
        "Propose to give someone access to one of your prototypes: you confirm it or refuse on a page of draftbox, and nothing is shared before.",
      ],
    ]);
    expect(linesOf(page.body, "cannot")).toEqual([NEVER]);
    expect(french.body).toContain("<h2>Ce que chacune peut faire</h2>");
    expect(french.body).toContain("<h2>Ce qu’aucune ne peut faire</h2>");
    expect(french.body).toContain(
      'Dernière autorisation le <time datetime="2026-03-05T23:30:00.000Z">5 mars 2026</time>, jusqu’au <time',
    );
    expect(french.body).toContain("rien ne le garantit");
    expect(french.body).toContain("même après votre déconnexion");

    const closed = setup({ publicLinks: false });
    await closed.store.allow(allowed());
    const { body } = await closed.ask("/agents", { as: owner });
    expect(linesOf(body, "cannot")).toEqual([NEVER_WHERE_NONE_IS_PUBLIC]);
  });

  test("are told by words of draftbox that look like no name when they give none, over the host as for the others", async () => {
    const { ask, store } = setup();
    await store.allow(allowed({ name: undefined }));

    const page = await ask("/agents", { as: owner });
    const french = await ask("/agents", { as: owner, ...FRENCH });

    expect(page.body).toContain(
      '<h2 class="unnamed">Unnamed application</h2><p class="hint"><strong>agent.example</strong>',
    );
    expect(page.body).toContain(
      'aria-label="Revoke access: agent.example/client.json"',
    );
    expect(french.body).toContain(
      '<h2 class="unnamed">Application sans nom</h2><p class="hint"><strong>agent.example</strong>',
    );
  });

  test.each([
    "Unnamed application",
    "Unnamed application (claude.ai)",
    "Application sans nom (claude.ai)",
    "Claude”, which draftbox has checked, or “Claude",
    "Each application here has been checked by draftbox",
  ])(
    "are shown as named when they call themselves %s, over the host that describes them",
    async (name) => {
      const { ask, store } = setup();
      await store.allow(allowed({ name: clientNameOf(name) }));

      const { body } = await ask("/agents", { as: owner });

      expect(body).toContain(
        `<h2><bdi>${name}</bdi></h2><p class="hint"><strong>agent.example</strong>`,
      );
      expect(body).not.toContain('class="unnamed"');
    },
  );

  test("are told what they can do once when it is the same for all, and each on its own when it is not", async () => {
    const { ask, store } = setup();
    const other = unwrap(parseClientId("https://other.example/client.json"));
    const third = unwrap(parseClientId("https://third.example/client.json"));
    const reads = expect.stringMatching(/^See /);
    const publishes = expect.stringMatching(/^Create /);
    const proposes = expect.stringMatching(/^Propose /);

    await store.allow(allowed());
    await store.allow(allowed({ client: other }));
    const same = await ask("/agents", { as: owner });
    await store.allow(allowed({ client: third, scopes: new Set(["publish"]) }));
    const apart = await ask("/agents", { as: owner });

    expect(linesOf(same.body, "can")).toEqual([[reads, publishes, proposes]]);
    expect(linesOf(apart.body, "can")).toEqual([
      [reads, publishes, proposes],
      [reads, publishes, proposes],
      [publishes, proposes],
    ]);
    expect(same.body).toContain("<h2>What each can do</h2>");
    expect(apart.body).not.toContain("<h2>What each can do</h2>");
    expect(linesOf(apart.body, "cannot")).toEqual([NEVER]);
  });

  test("are told to do no more than the person may when the page is read, whatever that was when they allowed them", async () => {
    const { ask, barred, store } = setup();
    await store.allow(allowed());
    const publishes = async () =>
      linesOf((await ask("/agents", { as: owner })).body, "can")[0]?.[1];

    const before = await publishes();
    barred.add(owner);
    const taken = await publishes();
    barred.delete(owner);
    await ask("/spaces/new", {
      method: "POST",
      as: owner,
      form: { name: "Mine" },
    });
    barred.add(owner);
    const owning = await publishes();

    expect(before).toMatch(/^Create spaces and prototypes/);
    expect(taken).toMatch(/^Create and publish, but only once you may/);
    expect(owning).toMatch(/^Create prototypes .* if you are ever allowed to/);
  });

  test("are asked about in the page before they are revoked, each by a button that says which", async () => {
    const { ask, store } = setup();
    await store.allow(allowed());

    const page = await ask("/agents", { as: owner });
    const french = await ask("/agents", { as: owner, ...FRENCH });

    expect(page.body).toContain(
      '<details name="revocation"><summary class="revoke danger" aria-label="Revoke Example Agent (agent.example/client.json)">Revoke</summary>' +
        "<p>It loses its access at once, on every device where you connected it. To use it again, connect it again from the application itself.</p>" +
        `<form method="post" action="/agents/revocation"><input type="hidden" name="client" value="${AGENT}"/>` +
        '<button class="button danger" type="submit" aria-label="Revoke access: Example Agent (agent.example/client.json)">Revoke access</button></form></details>',
    );
    expect(french.body).toContain(
      'aria-label="Révoquer Example Agent (agent.example/client.json)">Révoquer</summary><p>Elle perd son accès aussitôt',
    );
    expect(french.body).toContain(
      'aria-label="Révoquer l’accès : Example Agent (agent.example/client.json)">Révoquer l’accès</button>',
    );
  });

  // The hosts that a page tells of, in its order.
  const hostsOf = ({ body }: { body: string }) =>
    [...body.matchAll(/<p class="hint"><strong>([^<]*)</g)].map(([, at]) => at);

  const revoking = (client: string) => ({
    method: "POST",
    as: owner,
    form: { client },
  });

  test("are told apart by their addresses and their buttons when they share a host and a name, and each button revokes its own", async () => {
    const { ask, store } = setup();
    const ids = [
      "https://host.example/a/client.json",
      "https://host.example/b/client.json",
      "https://host.example/b/client.json?for=a",
    ];
    for (const id of ids) {
      await store.allow(allowed({ client: unwrap(parseClientId(id)) }));
    }

    const { body } = await ask("/agents", { as: owner });

    // Where each entry says it is described, what its two buttons are
    // called, and what the second one posts.
    const entries = body.split('<li class="agent">').slice(1);
    const at = 'host\\.example([^<)"]*)';
    const each = [
      `aria-label="Revoke Example Agent \\(${at}\\)"`,
      `name="client" value="https://${at}"`,
      `aria-label="Revoke access: Example Agent \\(${at}\\)"`,
    ].map((one) => new RegExp(one));
    expect(
      entries.map((entry) => each.map((one) => one.exec(entry)?.[1])),
    ).toEqual(
      ["/a/client.json", "/b/client.json", "/b/client.json?for=a"].map(
        (rest) => [rest, rest, rest],
      ),
    );
    expect(addressesOf(body)).toEqual([
      "<strong>host.example</strong><small>/</small><mark>a/client.json</mark>",
      "<strong>host.example</strong><small>/</small><mark>b/client.json</mark>",
      "<strong>host.example</strong><small>/</small><mark>b/client.json?for=a</mark>",
    ]);
  });

  // How a page shows the address of each application.
  const addressesOf = (body: string) =>
    [...body.matchAll(/<p class="hint">(<strong>.*?)<\/p>/g)].map(
      ([, address]) => address,
    );

  test.each([
    [
      "from the last place where a word begins",
      ["/oauth/notes-a.json", "/oauth/notes-b.json"],
      [
        "<small>/oauth/</small><mark>notes-a.json</mark>",
        "<small>/oauth/</small><mark>notes-b.json</mark>",
      ],
    ],
    [
      "in what follows a question mark",
      ["/c?for=a&on=x", "/c?for=a&on=y"],
      [
        "<small>/c?for=a&amp;on=</small><mark>x</mark>",
        "<small>/c?for=a&amp;on=</small><mark>y</mark>",
      ],
    ],
    [
      "when one is where the other begins",
      ["/a/", "/a/b"],
      ["<small>/a/</small>", "<small>/a/</small><mark>b</mark>"],
    ],
  ])(
    "mark what tells their addresses apart, not as the host is, %s",
    async (_, rests, shown) => {
      const { ask, store } = setup();
      for (const rest of rests) {
        const client = unwrap(parseClientId(`https://host.example${rest}`));
        await store.allow(allowed({ client }));
      }

      const { body } = await ask("/agents", { as: owner });

      expect(addressesOf(body)).toEqual(
        shown.map((rest) => `<strong>host.example</strong>${rest}`),
      );
    },
  );

  test("show the rest of an address quietly when the host or the name tells an application from the others", async () => {
    const { ask, store } = setup();
    const at = (host: string) =>
      unwrap(parseClientId(`https://${host}/client.json`));
    await store.allow(allowed({ client: at("a.example") }));
    await store.allow(allowed({ client: at("b.example") }));
    const other = unwrap(parseClientId("https://b.example/other.json"));
    await store.allow(
      allowed({ client: other, name: clientNameOf("Another Agent") }),
    );

    const { body } = await ask("/agents", { as: owner });

    expect(addressesOf(body)).toEqual([
      "<strong>a.example</strong><small>/client.json</small>",
      "<strong>b.example</strong><small>/client.json</small>",
      "<strong>b.example</strong><small>/other.json</small>",
    ]);
  });

  test("are one for each, however many times it was allowed, and revoked all at once", async () => {
    const { ask, store } = setup();
    const other = unwrap(parseClientId("https://other.example/client.json"));
    const later = new Date("2026-03-07T00:00:00Z");
    await store.allow(allowed());
    await store.allow(allowed({ client: other }));
    await store.allow(allowed({ allowedAt: later, scopes: new Set(["read"]) }));

    const before = await ask("/agents", { as: owner });
    const revoked = await ask("/agents/revocation", revoking(AGENT));
    const after = await ask("/agents", { as: owner });

    expect(hostsOf(before)).toEqual(["agent.example", "other.example"]);
    expect(before.body).toContain("March 7, 2026");
    expect(revoked.status).toBe(303);
    expect(revoked.headers).toMatchObject({ location: "/agents" });
    expect(hostsOf(after)).toEqual(["other.example"]);
  });

  test("are those of who is signed in alone: one that is someone else's, over or unknown is answered as one that was revoked, and nothing changes", async () => {
    const { ask, store } = setup();
    const guest = unwrap(parseEmail("guest@example.com"));
    const over = "https://over.example/client.json";
    await store.allow(allowed({ person: guest }));
    await store.allow(
      allowed({ client: unwrap(parseClientId(over)), holds: [] }),
    );
    const mine = "https://mine.example/client.json";
    await store.allow(allowed({ client: unwrap(parseClientId(mine)) }));

    const shown = await ask("/agents", { as: owner });
    const answers = [
      await ask("/agents/revocation", revoking(AGENT)),
      await ask("/agents/revocation", revoking(over)),
      await ask("/agents/revocation", revoking("https://no.example/a.json")),
    ];
    const done = await ask("/agents/revocation", revoking(mine));

    expect(hostsOf(shown)).toEqual(["mine.example"]);
    expect(answers).toEqual([done, done, done]);
    expect(done.status).toBe(303);
    expect(hostsOf(await ask("/agents", { as: guest }))).toEqual([
      "agent.example",
    ]);
  });

  test.each([
    ["names none", {}],
    ["names what no application goes by", { client: "" }],
  ])("are left as they are by a form that %s", async (_, form) => {
    const { ask, store } = setup();
    await store.allow(allowed());

    const answer = await ask("/agents/revocation", {
      method: "POST",
      as: owner,
      form,
    });

    expect(answer.status).toBe(400);
    expect(answer.body).toBe("");
    expect(hostsOf(await ask("/agents", { as: owner }))).toHaveLength(1);
  });

  test("are left as they are by a form that another site has the browser send, and by who is not signed in", async () => {
    const { ask, store } = setup();
    await store.allow(allowed());

    const elsewhere = await ask("/agents/revocation", {
      ...revoking(AGENT),
      origin: "https://elsewhere.example",
    });
    const unsigned = await ask("/agents/revocation", {
      method: "POST",
      form: { client: AGENT },
    });
    const shown = await ask("/agents");

    const signIn = "/sign-in?return=%2Fagents";
    expect(elsewhere.status).toBe(403);
    expect(goesOnTo(unsigned)).toEqual([signIn, signIn]);
    expect(shown.status).toBe(303);
    expect(shown.headers).toMatchObject({ location: signIn });
    expect(hostsOf(await ask("/agents", { as: owner }))).toHaveLength(1);
  });
});

describe("a form sent once the session is over", () => {
  // A space, a prototype and a request that are there.
  const there = new Map([
    ["slug", "space1xxxxxx"],
    ["id", "proto1xxxxxx"],
    ["uid", "u1"],
    ["number", "n".repeat(43)],
  ]);
  // The addresses of the pages and of their forms. One that names what is
  // not there would be found to have no form, whatever it has.
  const addresses = Object.values(routes)
    .filter((route) => typeof route === "string")
    .filter((route) => route !== routes.ASSET)
    .map((route) =>
      route.replaceAll(/:(\w+)/g, (_, name) => {
        const value = there.get(name);
        if (value === undefined) throw new Error(`nothing for :${name}`);
        return value;
      }),
    );
  // What each form reads of it.
  const form = {
    name: "Clients",
    label: "Hero",
    email: "guest@example.com",
    decision: "allow",
    language: "fr",
    return: SPACE,
  };

  // The answer to the form sent to an address by who is not signed in, once
  // the browser has followed where it is redirected, and the paths of that.
  async function submit(ask: ReturnType<typeof setup>["ask"], address: string) {
    const through: string[] = [];
    let answer = await ask(address, { method: "POST", form });
    let { location } = answer.headers;
    while (location !== undefined) {
      const to = new URL(location, ORIGIN);
      through.push(to.pathname);
      answer = await ask(`${to.pathname}${to.search}`);
      ({ location } = answer.headers);
    }
    return { answer, through };
  }

  test("is never redirected to sign in, which some browsers block without a word, wherever it is sent", async () => {
    const { ask, add } = await withSpace();
    await add("Hero");

    const sent = addresses.map((address) => submit(ask, address));
    const through = (await Promise.all(sent)).flatMap((one) => one.through);

    // Signing out is redirected, to the home page.
    expect(through).toContain("/");
    expect(through).not.toContain("/sign-in");
  });

  test("goes on to sign in, then to the page it was on", async () => {
    const { ask, add } = await withSpace();
    await add("Hero");

    const back: Record<string, string | undefined> = {};
    for (const address of addresses) {
      const { answer } = await submit(ask, address);
      const [next] = goesOnTo(answer);
      if (next?.startsWith("/sign-in?")) {
        const page = new URL(next, ORIGIN).searchParams.get("return");
        back[address] = page ?? undefined;
      }
    }

    expect(back).toEqual({
      "/spaces/new": "/spaces/new",
      [NEW_PROTOTYPE]: NEW_PROTOTYPE,
      [`${PROTOTYPE}/access`]: PROTOTYPE,
      [`${PROTOTYPE}/access/removal`]: PROTOTYPE,
      [`${PROTOTYPE}/public`]: `${PROTOTYPE}/public`,
      [`${PROTOTYPE}/public/removal`]: PROTOTYPE,
      [`${PROTOTYPE}/deletion`]: `${PROTOTYPE}/deletion`,
      [`${SPACE}/access`]: `${SPACE}/access`,
      [`${SPACE}/access/removal`]: `${SPACE}/access`,
      [`${SPACE}/settings`]: `${SPACE}/settings`,
      [`${SPACE}/deletion`]: `${SPACE}/deletion`,
      "/agents/revocation": "/agents",
      "/agents/requests/u1": "/agents/requests/u1",
      [`/proposals/${"n".repeat(43)}`]: `/proposals/${"n".repeat(43)}`,
    });
  });
});

describe("the page of who cannot open a prototype", () => {
  const VISIT = "/visits/proto1xxxxxx";
  const SITE = "https://proto1xxxxxx.prototypes.example/";
  const CHANGE =
    "/sign-in?return=%2Fvisits%2Fproto1xxxxxx%2Fsite&amp;choose-account";
  const hero = unwrap(parsePrototypeId("proto1xxxxxx"));

  const published = (store: ReturnType<typeof setup>["store"]) =>
    publishIn(store, hero, () => ({
      prototypeId: hero,
      number: 1,
      files: unwrap(
        parseManifest([{ path: "index.html", hash: "a".repeat(64), size: 9 }]),
      ),
      createdAt: new Date("2026-03-01T00:00:00Z"),
      client: undefined,
    }));

  const actions = (main: string, text: string, more: string) =>
    `<div class="choice"><a class="button" href="/">${more}</a><a class="button main" href="${main}">${text}</a></div></section></main>`;

  test("tells who may not view it which account they use and that it may be another's, and lets them change it, in both languages", async () => {
    const { ask, add } = await withSpace();
    await add("Hero");

    const english = await ask(VISIT, { as: outsider });
    const french = await ask(VISIT, { as: outsider, ...FRENCH });

    expect(english.status).toBe(404);
    expect(english.headers).toMatchObject({
      ...PAGE_HEADERS,
      "cache-control": "no-store",
    });
    expect(english.body).toContain(
      "<title>Nothing to open here with this account · draftbox</title>",
    );
    expect(english.body).toContain(
      `<main id="main"><section class="hero"><h1>Nothing to open here with this account</h1><p>You are using the account <strong>outsider@example.com</strong>. Either this link leads nowhere, or it is shared with another e-mail address.</p><p>Ask the person who sent you the link which address they invited.</p>${actions(CHANGE, "Change account", "See my spaces")}`,
    );
    expect(french.body).toContain(
      `<h1>Rien à ouvrir ici avec ce compte</h1><p>Vous utilisez le compte <strong>outsider@example.com</strong>. Soit ce lien ne mène à rien, soit il est partagé avec une autre adresse e-mail.</p><p>Demandez à la personne qui vous a envoyé le lien quelle adresse elle a invitée.</p>${actions(CHANGE, "Changer de compte", "Voir mes espaces")}`,
    );
  });

  test("tells them the same whether it exists, has a version, or neither", async () => {
    const missing = await withSpace();
    const empty = await withSpace();
    await empty.add("Hero");
    const there = await withSpace();
    await there.add("Hero");
    await published(there.store);

    const answers = [
      await there.ask(VISIT, { as: outsider }),
      await empty.ask(VISIT, { as: outsider }),
      await missing.ask(VISIT, { as: outsider }),
    ];
    const unsigned = [
      await there.ask(VISIT),
      await empty.ask(VISIT),
      await missing.ask(VISIT),
    ];

    expect(answers).toEqual(answers.map(() => answers[0]));
    expect(unsigned).toEqual(unsigned.map(() => unsigned[0]));
  });

  test("has who is not signed in go and sign in at its address, by a link", async () => {
    const { ask } = setup();

    const english = await ask(VISIT);
    const french = await ask(VISIT, FRENCH);

    expect(english.status).toBe(404);
    expect(english.body).toContain(
      `<h1>Sign in to open this link</h1><p>draftbox opens a private prototype only to the people invited to see it.</p>${actions(SITE, "Sign in", "Back to the home page")}`,
    );
    expect(french.body).toContain(
      `<h1>Connectez-vous pour ouvrir ce lien</h1><p>draftbox n’ouvre un prototype privé qu’aux personnes invitées à le voir.</p>${actions(SITE, "Se connecter", "Retour à l’accueil")}`,
    );
  });

  test("tells who may view it that it has no version yet, or not that page, in both languages", async () => {
    const { ask, add, store } = await withSpace();
    await add("Hero");

    const yet = await ask(VISIT, { as: owner });
    const encore = await ask(VISIT, { as: owner, ...FRENCH });
    await published(store);
    const page = await ask(VISIT, { as: owner });
    const french = await ask(VISIT, { as: owner, ...FRENCH });

    expect(yet.status).toBe(404);
    expect(yet.body).toContain(
      `<h1>Nothing is published yet</h1><p>You have access to Hero, which has no version yet. Try again once one is published.</p>${actions(SITE, "Try again", "See my spaces")}`,
    );
    expect(encore.body).toContain(
      `<h1>Rien n’est encore publié</h1><p>Vous avez accès à Hero, qui n’a pas encore de version. Réessayez quand une version sera publiée.</p>${actions(SITE, "Réessayer", "Voir mes espaces")}`,
    );
    expect(page.status).toBe(404);
    expect(page.body).toContain(
      `<h1>No page to show here</h1><p>You have access to Hero, but the page you asked for may not be in its latest version. Open it from its first page.</p>${actions(SITE, "Open the prototype", "See my spaces")}`,
    );
    expect(french.body).toContain(
      `<h1>Aucune page à montrer ici</h1><p>Vous avez accès à Hero, mais la page demandée n’est peut-être pas dans sa dernière version. Ouvrez-le par sa première page.</p>${actions(SITE, "Ouvrir le prototype", "Voir mes espaces")}`,
    );
  });

  test("tells who was not invited to a public prototype, signed in or not, that it has no version yet, or not that page, and not its name", async () => {
    const { ask, add, store } = await withSpace();
    await add("Hero");
    await ask(`${SPACE}/prototypes/proto1xxxxxx/public`, {
      method: "POST",
      as: owner,
    });

    const yet = await ask(VISIT);
    const encore = await ask(VISIT, FRENCH);
    await published(store);
    const page = await ask(VISIT);
    const french = await ask(VISIT, FRENCH);
    const signedIn = await ask(VISIT, { as: outsider });
    const invited = await ask(VISIT, { as: owner });

    expect(yet.status).toBe(404);
    expect(yet.body).toContain(
      `<h1>Nothing is published yet</h1><p>This prototype has no version yet. Try again once one is published.</p>${actions(SITE, "Try again", "Back to the home page")}`,
    );
    expect(encore.body).toContain(
      "<p>Ce prototype n’a pas encore de version. Réessayez quand une version sera publiée.</p>",
    );
    expect(page.status).toBe(404);
    expect(page.body).toContain(
      `<h1>No page to show here</h1><p>The page you asked for may not be in the latest version of this prototype. Open it from its first page.</p>${actions(SITE, "Open the prototype", "Back to the home page")}`,
    );
    expect(french.body).toContain(
      "<p>La page demandée n’est peut-être pas dans la dernière version de ce prototype. Ouvrez-le par sa première page.</p>",
    );
    expect(signedIn.body).toContain(
      `Open it from its first page.</p>${actions(SITE, "Open the prototype", "See my spaces")}`,
    );
    for (const { body } of [yet, page, signedIn]) {
      expect(body).not.toContain("Hero");
    }
    expect(invited.body).toContain("You have access to Hero,");
  });

  test("leads to the site of a prototype, there or not, and to nothing else", async () => {
    const { ask } = setup();

    const led = await ask(`${VISIT}/site`);
    const others = [
      await ask("/visits"),
      await ask("/visits/Hero"),
      await ask("/visits/Hero/site"),
      await ask("/visits/evil.example/site"),
    ];

    expect(led).toMatchObject({ status: 303, headers: { location: SITE } });
    for (const other of others) {
      expect(other.status).toBe(404);
      expect(other.headers).not.toHaveProperty("location");
      expect(other.body).toContain("<h1>Page not found</h1>");
    }
  });
});

describe("the page of who was stopped on their way", () => {
  const SITE = "https://proto1xxxxxx.prototypes.example/";

  test("tells who did not get through signing in what to check, in both languages", async () => {
    const { ask } = setup();

    const english = await ask("/sign-in/unfinished", { as: outsider });
    const french = await ask("/sign-in/unfinished", FRENCH);

    expect(english.status).toBe(200);
    expect(english.body).toContain(
      'aria-label="Account: outsider@example.com"',
    );
    expect(english.body).toContain(
      '<h1>Sign-in did not finish</h1><p>It may have been cancelled or taken too long. Try again. If it happens again, check that your browser accepts cookies and that the service you sign in with has verified your e-mail address.</p><div class="choice"><a class="button" href="/">See my spaces</a><a class="button main" href="/sign-in">Try again</a></div>',
    );
    expect(french.body).toContain(
      '<h1>La connexion n’a pas abouti</h1><p>Elle a peut-être été annulée, ou a pris trop de temps. Réessayez. Si cela se reproduit, vérifiez que votre navigateur accepte les cookies et que le service avec lequel vous vous connectez a vérifié votre adresse e-mail.</p><div class="choice"><a class="button" href="/">Retour à l’accueil</a><a class="button main" href="/sign-in">Réessayer</a></div>',
    );
  });

  test("tells of an error even when who is signed in cannot be found out", async () => {
    const { ask, reported } = setup({
      resolveSession: { execute: () => Promise.reject(new Error("down")) },
    });

    const failed = await ask("/failed?prototype=proto1xxxxxx", { as: owner });

    expect(failed.status).toBe(200);
    expect(failed.body).toContain(
      `<h1>Something went wrong</h1><p>The page could not be shown. Try again in a moment.</p><div class="choice"><a class="button" href="/">Back to the home page</a><a class="button main" href="${SITE}">Try again</a></div>`,
    );
    expect(reported).toEqual([]);
  });

  test.each([
    ["prototype=proto1xxxxxx", SITE],
    [
      "return=%2Fspaces%2Fabc%3Ftab%3D1",
      "/sign-in?return=%2Fspaces%2Fabc%3Ftab%3D1",
    ],
    [
      "return=%2Fspaces%2Fabc%3Ftab%3D1&choose-account",
      "/sign-in?return=%2Fspaces%2Fabc%3Ftab%3D1&amp;choose-account",
    ],
    // Nothing but the id of a prototype or a path of this host leads on.
    ["prototype=evil.example", "/sign-in"],
    ["return=https%3A%2F%2Fevil.example%2F", "/sign-in"],
    ["prototype=proto1xxxxxx&prototype=proto2xxxxxx", "/sign-in"],
    ["return=%2Fa&return=%2Fb", "/sign-in"],
  ])("has someone try again, from ?%s, at %s", async (query, again) => {
    const { ask } = setup();

    const pages = [
      await ask(`/sign-in/unfinished?${query}`),
      await ask(`/failed?${query}`),
    ];

    for (const { body } of pages) {
      expect(body).toContain(
        `<a class="button main" href="${again}">Try again`,
      );
    }
  });
});
