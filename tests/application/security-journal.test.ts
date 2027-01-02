import { describe, expect, test } from "vitest";
import {
  randomProposalNumbers,
  randomPublishingTickets,
  randomSessionTokens,
} from "../../src/adapters/system/session-tokens.ts";
import { proposeAccess } from "../../src/application/access-proposal.ts";
import { canViewPrototype } from "../../src/application/can-view-prototype.ts";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { createSpace } from "../../src/application/create-space.ts";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../src/application/delete-space.ts";
import { explainVisit } from "../../src/application/explain-visit.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listSpaceAccess } from "../../src/application/list-space-access.ts";
import {
  makePrivate,
  makePublic,
} from "../../src/application/open-prototype.ts";
import type { SecurityEvent } from "../../src/application/ports/security-event.ts";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { issuePublishingTicket } from "../../src/application/publishing-ticket.ts";
import { renameSpace } from "../../src/application/rename-space.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import { revokeAgent } from "../../src/application/revoke-agent.ts";
import { servePrototypeFile } from "../../src/application/serve-prototype-file.ts";
import { beginSignIn, completeSignIn } from "../../src/application/sign-in.ts";
import {
  viewPrototype,
  viewPrototypeVersions,
} from "../../src/application/view-prototype.ts";
import { viewOwnedSpace, viewSpace } from "../../src/application/view-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import {
  allowed,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import {
  type Email,
  parseEmail,
  parseProposedEmail,
} from "../../src/domain/email.ts";
import {
  type Prototype,
  type PrototypeId,
  parsePrototypeId,
  parsePrototypeLabel,
} from "../../src/domain/prototype.ts";
import {
  parseSpaceName,
  parseSpaceSlug,
  type Space,
  type SpaceSlug,
} from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryIdentityProvider } from "./in-memory-identity-provider.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));
const viewer = unwrap(parseEmail("viewer@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));
const client = unwrap(parseClientId("https://agent.example/client.json"));
const now = new Date("2026-03-01T00:00:00Z");
const landing: Space = {
  slug: unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
  name: unwrap(parseSpaceName("Landing pages")),
  createdAt: now,
};
const hero: Prototype = {
  id: unwrap(parsePrototypeId("p1aaaaaaaaaa")),
  spaceId: landing.slug,
  label: unwrap(parsePrototypeLabel("Hero v2")),
  createdAt: now,
  openTo: { kind: "invited" },
};
const missing = {
  slug: unwrap(parseSpaceSlug("zzzzzzzzzzzz")),
  id: unwrap(parsePrototypeId("p9aaaaaaaaaa")),
};

const wholeSpace = { scope: "space" } as const;

function setup() {
  const store = inMemoryStore({
    spaces: [
      {
        space: landing,
        access: unwrap(
          grant(foundSpaceAccess(owner), owner, viewer, wholeSpace),
        ),
      },
    ],
    prototypes: [hero],
  });
  const { provider, prove, decline } = inMemoryIdentityProvider();
  const deps = {
    ...store,
    identity: provider,
    tokens: randomSessionTokens,
    ticketSecrets: randomPublishingTickets,
    proposalNumbers: randomProposalNumbers,
    creators: { includes: (email: Email) => email === owner },
    ids: { prototypeId: () => missing.id, spaceSlug: () => missing.slug },
    clock: { now: () => now },
  };
  return { deps, prove, decline, events: store.events };
}

type Deps = ReturnType<typeof setup>["deps"];

const agentOf = (person: Email) =>
  unwrap(
    allowed(
      {
        person,
        client,
        grant: unwrap(parseGrantId("g1")),
        scopes: new Set(["publish"]),
      },
      "publish",
    ),
  );

// What the owner of a space alone does, to it or to a prototype of it.
const ON_A_SPACE: Record<
  string,
  (deps: Deps, actor: Email, space: SpaceSlug) => Promise<unknown>
> = {
  renames: (deps, actor, space) =>
    renameSpace(deps).execute({ actor, space, name: "Customers" }),
  deletes: (deps, actor, space) => deleteSpace(deps).execute({ actor, space }),
  "manages a page of": (deps, actor, space) =>
    viewOwnedSpace(deps).execute({ actor, space }),
  "lists who has access to": (deps, actor, space) =>
    listSpaceAccess(deps).execute({ actor, space }),
  "adds a prototype to": (deps, actor, space) =>
    createPrototype(deps).execute({ actor, space, label: "Pricing" }),
};
const ON_A_PROTOTYPE: Record<
  string,
  (deps: Deps, actor: Email, prototypeId: PrototypeId) => Promise<unknown>
> = {
  manages: (deps, actor, prototypeId) =>
    viewPrototype(deps).execute({ actor, prototypeId }),
  "lists the versions of": (deps, actor, prototypeId) =>
    viewPrototypeVersions(deps).execute({ actor, prototypeId }),
  deletes: (deps, actor, prototypeId) =>
    deletePrototype(deps).execute({ actor, prototypeId }),
  "prepares a version of": (deps, actor, prototypeId) =>
    prepareVersion(deps).execute({ actor, prototypeId, files: [] }),
  "publishes a version of": (deps, actor, prototypeId) =>
    publishVersion(deps).execute({ actor, prototypeId, files: [] }),
  // It is private already: its owner changes nothing.
  "makes private": (deps, actor, prototypeId) =>
    makePrivate(deps).execute({ actor, prototypeId }),
  "has an agent ask for a ticket to publish": (deps, actor, prototypeId) =>
    issuePublishingTicket(deps).execute({
      actor: agentOf(actor),
      prototypeId,
    }),
  "has an agent propose to share": (deps, actor, prototypeId) =>
    proposeAccess(deps).execute({
      actor: agentOf(actor),
      prototypeId,
      email: unwrap(parseProposedEmail("lea@example.org")),
    }),
};

const reached = {
  space: { space: landing.slug, target: wholeSpace },
  prototype: {
    space: landing.slug,
    target: { scope: "prototype", prototypeId: hero.id },
  },
} as const;

describe("what the journal is told of who acts as an owner", () => {
  test.each(Object.entries(ON_A_SPACE))(
    "tells of who %s a space that is not theirs, even one they view, and of no owner nor of a space that is not",
    async (_, act) => {
      const refused = setup();
      const letIn = setup();

      await act(refused.deps, stranger, landing.slug);
      await act(refused.deps, viewer, landing.slug);
      await act(letIn.deps, owner, landing.slug);
      await act(letIn.deps, stranger, missing.slug);

      expect(refused.events).toEqual([
        { kind: "access-refused", ...reached.space },
        { kind: "access-refused", ...reached.space },
      ]);
      expect(letIn.events).toEqual([]);
    },
  );

  test.each(Object.entries(ON_A_PROTOTYPE))(
    "tells of who %s a prototype that is not theirs, even one they view, and of no owner nor of a prototype that is not",
    async (_, act) => {
      const refused = setup();
      const letIn = setup();

      await act(refused.deps, stranger, hero.id);
      await act(refused.deps, viewer, hero.id);
      await act(letIn.deps, owner, hero.id);
      await act(letIn.deps, stranger, missing.id);

      expect(refused.events).toEqual([
        { kind: "access-refused", ...reached.prototype },
        { kind: "access-refused", ...reached.prototype },
      ]);
      expect(letIn.events).toEqual([]);
    },
  );
});

describe("what the journal is told of who views", () => {
  test("tells of who views a space they see nothing of, and of no other", async () => {
    const { deps, events } = setup();
    const view = viewSpace(deps);

    await view.execute({ actor: stranger, space: landing.slug });
    await view.execute({ actor: viewer, space: landing.slug });
    await view.execute({ actor: owner, space: landing.slug });
    await view.execute({ actor: stranger, space: missing.slug });

    expect(events).toEqual([{ kind: "access-refused", ...reached.space }]);
  });

  test.each<
    [string, (deps: Deps, viewer: Email, id: PrototypeId) => Promise<unknown>]
  >([
    [
      "asks for a prototype",
      (deps, viewer, prototypeId) =>
        canViewPrototype(deps).execute({ viewer, prototypeId }),
    ],
    [
      "opens a file of a prototype",
      (deps, viewer, prototypeId) =>
        servePrototypeFile(deps).execute({
          visitor: { kind: "person", email: viewer },
          prototypeId,
          path: "",
        }),
    ],
  ])("tells of who %s they may not view, and of no other", async (_, act) => {
    const { deps, events } = setup();

    await act(deps, stranger, hero.id);
    await act(deps, viewer, hero.id);
    await act(deps, owner, hero.id);
    await act(deps, stranger, missing.id);

    expect(events).toEqual([{ kind: "access-refused", ...reached.prototype }]);
  });

  test("tells nothing more of who is then told why they see nothing", async () => {
    const { deps, events } = setup();

    await explainVisit(deps).execute({
      visitor: { kind: "person", email: stranger },
      prototypeId: hero.id,
    });

    expect(events).toEqual([]);
  });
});

describe("what the journal is told of sharing", () => {
  test.each([
    ["the space", reached.space.target],
    ["a prototype", reached.prototype.target],
  ])(
    "tells once of %s that is given and taken back, however many times it is asked",
    async (_, target) => {
      const { deps, events } = setup();
      const asked = { actor: owner, space: landing.slug, email: guest, target };

      await revokeAccess(deps).execute(asked);
      await grantAccess(deps).execute(asked);
      await grantAccess(deps).execute(asked);
      await grantAccess(deps).execute({ ...asked, email: owner });
      await revokeAccess(deps).execute(asked);
      await revokeAccess(deps).execute(asked);

      expect(events).toEqual<SecurityEvent[]>([
        { kind: "access-granted", space: landing.slug, target },
        { kind: "access-revoked", space: landing.slug, target },
      ]);
    },
  );

  test.each([
    ["gives", grantAccess],
    ["takes back", revokeAccess],
  ])(
    "tells of who %s an access to what is not theirs, and of nothing for a space or a prototype that is not",
    async (_, share) => {
      const { deps, events } = setup();
      const asked = { email: viewer, target: wholeSpace };
      const elsewhere = {
        scope: "prototype",
        prototypeId: missing.id,
      } as const;

      await share(deps).execute({
        ...asked,
        actor: viewer,
        space: landing.slug,
      });
      await share(deps).execute({
        ...asked,
        actor: owner,
        space: missing.slug,
      });
      await share(deps).execute({
        actor: owner,
        space: landing.slug,
        email: viewer,
        target: elsewhere,
      });

      expect(events).toEqual([{ kind: "access-refused", ...reached.space }]);
    },
  );
});

describe("what the journal is told of a public prototype", () => {
  test("tells once that its owner made it public, then private, however many times they ask", async () => {
    const { deps, events } = setup();
    const asked = { actor: owner, prototypeId: hero.id };

    await makePrivate(deps).execute(asked);
    await makePublic(deps).execute(asked);
    await makePublic(deps).execute(asked);
    await makePrivate(deps).execute(asked);

    const which = { space: landing.slug, prototypeId: hero.id };
    expect(events).toEqual<SecurityEvent[]>([
      { kind: "made-public", ...which },
      { kind: "made-private", ...which },
    ]);
  });

  test("tells of who would make public one that is not theirs, even one they view", async () => {
    const { deps, events } = setup();

    await makePublic(deps).execute({ actor: viewer, prototypeId: hero.id });
    await makePublic(deps).execute({ actor: owner, prototypeId: missing.id });

    expect(events).toEqual([{ kind: "access-refused", ...reached.prototype }]);
  });
});

describe("what the journal is told of people and their agents", () => {
  test("tells that someone signed in, and that someone was refused, and not who", async () => {
    const { deps, events, prove, decline } = setup();
    const complete = completeSignIn(deps);
    const first = await beginSignIn(deps).execute({ account: "any" });
    const second = await beginSignIn(deps).execute({ account: "any" });

    await complete.execute({
      returned: await prove(first.url, { email: guest }),
      transaction: first.transaction,
      presented: undefined,
    });
    await complete.execute({
      returned: await decline(second.url),
      transaction: second.transaction,
      presented: undefined,
    });
    await complete.execute({
      returned: await prove(second.url, { email: guest }),
      transaction: undefined,
      presented: undefined,
    });

    expect(events).toEqual([
      { kind: "signed-in" },
      { kind: "sign-in-refused" },
      { kind: "sign-in-refused" },
    ]);
  });

  test("tells of who tries to found a space and may not, and of nobody who may", async () => {
    const { deps, events } = setup();
    const create = createSpace(deps);

    await create.execute({ actor: owner, name: "Customers" });
    await create.execute({ actor: stranger, name: "Customers" });

    expect(events).toEqual([{ kind: "founding-refused", client: undefined }]);
  });

  test("tells of a space that an agent founds, and of one it may not found, through which client", async () => {
    const { deps, events } = setup();
    const create = createSpace(deps);

    await create.execute({ actor: agentOf(stranger), name: "Customers" });
    await create.execute({ actor: agentOf(owner), name: "" });
    await create.execute({ actor: agentOf(owner), name: "Customers" });

    expect(events).toEqual<SecurityEvent[]>([
      { kind: "founding-refused", client },
      { kind: "agent-founded", client, space: missing.slug },
    ]);
  });

  test("tells once of an agent that is revoked, and not of one that was never allowed", async () => {
    const { deps, events } = setup();
    await deps.allow({
      person: owner,
      client,
      name: undefined,
      scopes: new Set(["read"]),
      allowedAt: now,
      lasts: 60,
      holds: [],
    });

    await revokeAgent(deps).execute({ actor: stranger, client });
    await revokeAgent(deps).execute({ actor: owner, client });
    await revokeAgent(deps).execute({ actor: owner, client });

    expect(events).toEqual([{ kind: "agent-revoked", client }]);
  });
});
