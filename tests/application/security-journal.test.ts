import { describe, expect, test } from "vitest";
import {
  randomPublishingTickets,
  randomSessionTokens,
} from "../../src/adapters/system/session-tokens.ts";
import { canViewPrototype } from "../../src/application/can-view-prototype.ts";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { createSpace } from "../../src/application/create-space.ts";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../src/application/delete-space.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listSpaceAccess } from "../../src/application/list-space-access.ts";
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
import { viewSpace } from "../../src/application/view-space.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import {
  allowed,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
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
};
const missing = {
  slug: unwrap(parseSpaceSlug("zzzzzzzzzzzz")),
  id: unwrap(parsePrototypeId("p9aaaaaaaaaa")),
};

function setup() {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero],
  });
  const { provider, prove, decline } = inMemoryIdentityProvider();
  const deps = {
    ...store,
    identity: provider,
    tokens: randomSessionTokens,
    ticketSecrets: randomPublishingTickets,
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

const wholeSpace = { scope: "space" } as const;

// What each use case that asks for a space, or for a prototype, does.
const ON_A_SPACE: Record<
  string,
  (deps: Deps, actor: Email, space: SpaceSlug) => Promise<unknown>
> = {
  renames: (deps, actor, space) =>
    renameSpace(deps).execute({ actor, space, name: "Customers" }),
  deletes: (deps, actor, space) => deleteSpace(deps).execute({ actor, space }),
  views: (deps, actor, space) => viewSpace(deps).execute({ actor, space }),
  "lists who has access to": (deps, actor, space) =>
    listSpaceAccess(deps).execute({ actor, space }),
  "adds a prototype to": (deps, actor, space) =>
    createPrototype(deps).execute({ actor, space, label: "Pricing" }),
};
const ON_A_PROTOTYPE: Record<
  string,
  (deps: Deps, actor: Email, prototypeId: PrototypeId) => Promise<unknown>
> = {
  "asks to view": (deps, viewer, prototypeId) =>
    canViewPrototype(deps).execute({ viewer, prototypeId }),
  "opens a file of": (deps, viewer, prototypeId) =>
    servePrototypeFile(deps).execute({ viewer, prototypeId, path: "" }),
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
  "has an agent ask for a ticket to publish": (deps, actor, prototypeId) =>
    issuePublishingTicket(deps).execute({
      actor: agentOf(actor),
      prototypeId,
    }),
};

describe("what the journal is told of a space", () => {
  test.each(Object.entries(ON_A_SPACE))(
    "tells of who %s a space that is not theirs, and of no owner nor of a space that is not",
    async (_, act) => {
      const refused = setup();
      const letIn = setup();

      await act(refused.deps, stranger, landing.slug);
      await act(letIn.deps, owner, landing.slug);
      await act(letIn.deps, stranger, missing.slug);

      expect(refused.events).toEqual([
        { kind: "access-refused", space: landing.slug, target: wholeSpace },
      ]);
      expect(letIn.events).toEqual([]);
    },
  );
});

describe("what the journal is told of a prototype", () => {
  test.each(Object.entries(ON_A_PROTOTYPE))(
    "tells of who %s a prototype that is not theirs, and of no owner nor of a prototype that is not",
    async (_, act) => {
      const refused = setup();
      const letIn = setup();

      await act(refused.deps, stranger, hero.id);
      await act(letIn.deps, owner, hero.id);
      await act(letIn.deps, stranger, missing.id);

      expect(refused.events).toEqual([
        {
          kind: "access-refused",
          space: landing.slug,
          target: { scope: "prototype", prototypeId: hero.id },
        },
      ]);
      expect(letIn.events).toEqual([]);
    },
  );
});

describe("what the journal is told of sharing", () => {
  test.each([
    ["given", grantAccess, "access-granted"],
    ["taken back", revokeAccess, "access-revoked"],
  ] as const)(
    "tells of an access that is %s, of one that someone else tries to, and of no other",
    async (_, share, kind) => {
      const { deps, events } = setup();
      const asked = { space: landing.slug, email: guest };
      const target = { scope: "prototype", prototypeId: hero.id } as const;
      const elsewhere = { ...target, prototypeId: missing.id };

      await share(deps).execute({ ...asked, actor: owner, target });
      await share(deps).execute({ ...asked, actor: stranger, target });
      await share(deps).execute({ ...asked, actor: owner, target: elsewhere });

      expect(events).toEqual<SecurityEvent[]>([
        { kind, space: landing.slug, target },
        { kind: "access-refused", space: landing.slug, target },
      ]);
    },
  );

  test("tells of no access that a space which is gone does not take", async () => {
    const { deps, events } = setup();
    const grant = grantAccess({
      ...deps,
      access: { update: async () => ({ ok: false, error: "space-not-found" }) },
    });
    const revoke = revokeAccess({
      ...deps,
      access: { update: async () => ({ ok: false, error: "space-not-found" }) },
    });
    const asked = {
      actor: owner,
      space: landing.slug,
      email: guest,
      target: wholeSpace,
    };

    await grant.execute(asked);
    await revoke.execute(asked);

    expect(events).toEqual([]);
  });
});

describe("what the journal is told of people and their agents", () => {
  test("tells that someone signed in, and that someone was refused, and not who", async () => {
    const { deps, events, prove, decline } = setup();
    const complete = completeSignIn(deps);
    const first = await beginSignIn(deps).execute();
    const second = await beginSignIn(deps).execute();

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

    expect(events).toEqual([
      { kind: "signed-in" },
      { kind: "sign-in-refused" },
    ]);
  });

  test("tells of who tries to found a space and may not, and of nobody who may", async () => {
    const { deps, events } = setup();
    const create = createSpace(deps);

    await create.execute({ actor: owner, name: "Customers" });
    await create.execute({ actor: stranger, name: "Customers" });

    expect(events).toEqual([{ kind: "founding-refused" }]);
  });

  test("tells of an agent that is revoked", async () => {
    const { deps, events } = setup();

    await revokeAgent(deps).execute({ actor: owner, client });

    expect(events).toEqual([{ kind: "agent-revoked", client }]);
  });
});
