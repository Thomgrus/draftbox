import { describe, expect, expectTypeOf, test } from "vitest";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { listSpacesSharedWithMe } from "../../src/application/list-spaces-shared-with-me.ts";
import type {
  CanCreateSpace,
  CreatePrototype,
  CreateSpace,
  DeletePrototype,
  DeleteSpace,
  GrantAccess,
  ListAllowedAgents,
  ListMySpaces,
  ListSpaceAccess,
  ListSpacesSharedWithMe,
  PrepareVersion,
  PublishTexts,
  PublishVersion,
  RenameSpace,
  RevokeAccess,
  RevokeAgent,
  ViewPrototype,
  ViewPrototypeVersions,
  ViewSpace,
} from "../../src/application/ports/driving.ts";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import {
  viewPrototype,
  viewPrototypeVersions,
} from "../../src/application/view-prototype.ts";
import { viewSpace } from "../../src/application/view-space.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import {
  type Actor,
  type Agent,
  type AgentScope,
  type Allowed,
  allowed,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import type { Email } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import {
  clients,
  guest,
  hero,
  landing,
  owner,
  portal,
} from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const client = unwrap(parseClientId("https://agent.example/client.json"));
const grantId = unwrap(parseGrantId("approval-1"));
const page = { path: "index.html", hash: "a".repeat(64), size: 120 };
const now = new Date("2026-03-01T00:00:00Z");
const created = unwrap(parsePrototypeId("p9aaaaaaaaaa"));

const scopeMissing = { ok: false, error: "scope-missing" };
const prototypeNotFound = { ok: false, error: "prototype-not-found" };
const spaceNotFound = { ok: false, error: "space-not-found" };

// An agent of the owner, with the scopes the owner gave it.
function agentWith(...scopes: readonly AgentScope[]): Agent {
  return { person: owner, client, grant: grantId, scopes: new Set(scopes) };
}

// The owner has a space, landing, with a prototype, hero. A guest has
// another, clients, with a prototype, portal, and lets the owner view it.
function setup() {
  const store = inMemoryStore({
    spaces: [
      { space: landing, access: foundSpaceAccess(owner) },
      {
        space: clients,
        access: unwrap(
          grant(foundSpaceAccess(guest), guest, owner, { scope: "space" }),
        ),
      },
    ],
    prototypes: [hero, portal],
  });
  const deps = {
    ...store,
    clock: { now: () => now },
    ids: { prototypeId: () => created },
  };
  return {
    store,
    listMySpaces: listMySpaces(deps),
    listSpacesSharedWithMe: listSpacesSharedWithMe(deps),
    viewSpace: viewSpace(deps),
    viewPrototype: viewPrototype(deps),
    viewPrototypeVersions: viewPrototypeVersions(deps),
    createPrototype: createPrototype(deps),
    prepareVersion: prepareVersion(deps),
    publishVersion: publishVersion(deps),
    deletePrototype: deletePrototype(deps),
    revokeAccess: revokeAccess(deps),
  };
}

describe("an agent that may only read", () => {
  const agent = agentWith("read");

  test("reads what the person it acts for can", async () => {
    const useCases = setup();
    const actor = unwrap(allowed(agent, "read"));

    expect(await useCases.listMySpaces.execute({ actor })).toEqual([landing]);
    expect(await useCases.listSpacesSharedWithMe.execute({ actor })).toEqual([
      clients,
    ]);
    expect(
      await useCases.viewSpace.execute({ actor, space: clients.slug }),
    ).toEqual({
      ok: true,
      value: { space: clients, owned: false, prototypes: [portal] },
    });
  });

  test("is told of a prototype and its versions, and not who it is shared with, which the person is told", async () => {
    const useCases = setup();
    const actor = unwrap(allowed(agent, "read"));
    await useCases.store.access.update(landing.slug, (access) =>
      grant(access, owner, guest, { scope: "prototype", prototypeId: hero.id }),
    );
    const view = { space: landing, prototype: hero, versions: [] };

    expect(
      await useCases.viewPrototypeVersions.execute({
        actor,
        prototypeId: hero.id,
      }),
    ).toStrictEqual({ ok: true, value: view });
    expect(
      await useCases.viewPrototype.execute({
        actor: owner,
        prototypeId: hero.id,
      }),
    ).toEqual({ ok: true, value: { ...view, viewers: [guest] } });
  });

  test("is told nothing of a prototype the person only views, as the person is", async () => {
    const useCases = setup();
    const actor = unwrap(allowed(agent, "read"));
    const ofPortal = { prototypeId: portal.id };

    expect(
      await useCases.viewPrototypeVersions.execute({ actor, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(
      await useCases.viewPrototype.execute({ actor: owner, ...ofPortal }),
    ).toEqual(prototypeNotFound);
  });

  test("is refused the scopes to publish and to delete, as missing", () => {
    expect(allowed(agent, "publish")).toEqual(scopeMissing);
    expect(allowed(agent, "delete")).toEqual(scopeMissing);
  });
});

describe("an agent that may publish", () => {
  const actor = unwrap(allowed(agentWith("publish"), "publish"));

  test("publishes in a space of the person it acts for, and the version tells through which client", async () => {
    const useCases = setup();
    useCases.store.upload(created, page);

    const prototype = await useCases.createPrototype.execute({
      actor,
      space: landing.slug,
      label: "Pricing",
    });
    const version = { actor, prototypeId: created, files: [page] };
    const uploads = await useCases.prepareVersion.execute(version);
    const published = await useCases.publishVersion.execute(version);

    expect(prototype).toMatchObject({ ok: true, value: { id: created } });
    expect(uploads).toEqual({ ok: true, value: [] });
    expect(published).toMatchObject({ ok: true, value: { number: 1, client } });
    expect(
      await useCases.viewPrototype.execute({
        actor: owner,
        prototypeId: created,
      }),
    ).toMatchObject({ value: { versions: [{ number: 1, client }] } });
  });

  test("leaves no client on the version the person publishes themselves", async () => {
    const useCases = setup();
    useCases.store.upload(hero.id, page);

    const published = await useCases.publishVersion.execute({
      actor: owner,
      prototypeId: hero.id,
      files: [page],
    });

    expect(unwrap(published).client).toBeUndefined();
  });

  test.each([
    ["the person", "the agent", owner, actor, undefined],
    ["the agent", "the person", actor, owner, client],
  ])(
    "leaves the version %s published as it is when %s publishes the same files",
    async (_, __, first, second, kept) => {
      const useCases = setup();
      useCases.store.upload(hero.id, page);
      const version = { prototypeId: hero.id, files: [page] };
      await useCases.publishVersion.execute({ actor: first, ...version });

      const again = await useCases.publishVersion.execute({
        actor: second,
        ...version,
      });

      expect(unwrap(again)).toMatchObject({ number: 1 });
      expect(unwrap(again).client).toBe(kept);
      expect(
        (await useCases.store.versions.recent(hero.id, 9)).map(
          (each) => each.client,
        ),
      ).toEqual([kept]);
    },
  );

  test("is refused where the person owns nothing, as the person is", async () => {
    const useCases = setup();
    useCases.store.upload(portal.id, page);
    const inClients = { space: clients.slug, label: "Pricing" };
    const ofPortal = { prototypeId: portal.id, files: [page] };

    expect(
      await useCases.createPrototype.execute({ actor, ...inClients }),
    ).toEqual(spaceNotFound);
    expect(
      await useCases.createPrototype.execute({ actor: owner, ...inClients }),
    ).toEqual(spaceNotFound);
    expect(
      await useCases.prepareVersion.execute({ actor, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(
      await useCases.prepareVersion.execute({ actor: owner, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(
      await useCases.publishVersion.execute({ actor, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(
      await useCases.publishVersion.execute({ actor: owner, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(await useCases.store.versions.latest(portal.id)).toBeUndefined();
  });

  test("is refused the scope to delete, as missing", () => {
    expect(allowed(agentWith("read", "publish"), "delete")).toEqual(
      scopeMissing,
    );
  });
});

describe("an agent that may delete", () => {
  const actor = unwrap(allowed(agentWith("delete"), "delete"));

  test("deletes a prototype of the person it acts for", async () => {
    const useCases = setup();

    const deleted = await useCases.deletePrototype.execute({
      actor,
      prototypeId: hero.id,
    });

    expect(deleted).toEqual({ ok: true, value: undefined });
    expect(await useCases.store.prototypes.findById(hero.id)).toBeUndefined();
  });

  test("is refused a prototype the person only views, as the person is", async () => {
    const useCases = setup();
    const ofPortal = { prototypeId: portal.id };

    expect(
      await useCases.deletePrototype.execute({ actor, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(
      await useCases.deletePrototype.execute({ actor: owner, ...ofPortal }),
    ).toEqual(prototypeNotFound);
    expect(await useCases.store.prototypes.findById(portal.id)).toEqual(portal);
  });
});

describe("the rights of an agent", () => {
  test("are those of the person when it acts: what the person no longer views, it no longer reads", async () => {
    const useCases = setup();
    const actor = unwrap(allowed(agentWith("read"), "read"));
    const view = () =>
      useCases.viewSpace.execute({ actor, space: clients.slug });
    const before = await view();

    await useCases.revokeAccess.execute({
      actor: guest,
      space: clients.slug,
      email: owner,
      target: { scope: "space" },
    });

    expect(before.ok).toBe(true);
    expect(await view()).toEqual(spaceNotFound);
    expect(await useCases.listSpacesSharedWithMe.execute({ actor })).toEqual(
      [],
    );
  });
});

type ActorOf<UseCase extends { execute(input: never): unknown }> = Parameters<
  UseCase["execute"]
>[0]["actor"];

describe("who may run a use case", () => {
  test("is a person alone for sharing, for agents and for what is done to a space", () => {
    expectTypeOf<ActorOf<CreateSpace>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<CanCreateSpace>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<RenameSpace>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<DeleteSpace>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<GrantAccess>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<RevokeAccess>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<ListSpaceAccess>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<ViewPrototype>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<ListAllowedAgents>>().toEqualTypeOf<Email>();
    expectTypeOf<ActorOf<RevokeAgent>>().toEqualTypeOf<Email>();
    expectTypeOf<Allowed<AgentScope>>().not.toExtend<Email>();
  });

  test("is a person, or an agent that holds the scope of the use case", () => {
    type Reader = Actor<"read">;
    type Publisher = Actor<"publish">;
    expectTypeOf<ActorOf<ListMySpaces>>().toEqualTypeOf<Reader>();
    expectTypeOf<ActorOf<ListSpacesSharedWithMe>>().toEqualTypeOf<Reader>();
    expectTypeOf<ActorOf<ViewSpace>>().toEqualTypeOf<Reader>();
    expectTypeOf<ActorOf<ViewPrototypeVersions>>().toEqualTypeOf<Reader>();
    expectTypeOf<ActorOf<CreatePrototype>>().toEqualTypeOf<Publisher>();
    expectTypeOf<ActorOf<PrepareVersion>>().toEqualTypeOf<Publisher>();
    expectTypeOf<ActorOf<PublishVersion>>().toEqualTypeOf<Publisher>();
    expectTypeOf<ActorOf<PublishTexts>>().toEqualTypeOf<Publisher>();
    expectTypeOf<ActorOf<DeletePrototype>>().toEqualTypeOf<Actor<"delete">>();
  });

  test("is no agent that holds another scope, or that was not asked for one", () => {
    expectTypeOf<Allowed<"publish">>().toExtend<Actor<"publish">>();
    expectTypeOf<Allowed<"read">>().not.toExtend<Actor<"publish">>();
    expectTypeOf<Allowed<"publish">>().not.toExtend<Actor<"delete">>();
    expectTypeOf<Allowed<"publish">>().not.toExtend<Actor<"read">>();
    expectTypeOf<Allowed<"read" | "publish">>().not.toExtend<
      Actor<"publish">
    >();
    expectTypeOf<Agent>().not.toExtend<Actor<AgentScope>>();
  });

  test("is told who a prototype is shared with only when a person", () => {
    type Told<UseCase extends { execute(input: never): unknown }> =
      Awaited<ReturnType<UseCase["execute"]>> extends infer Answer
        ? Answer extends { readonly ok: true; readonly value: infer Shown }
          ? Shown
          : never
        : never;
    expectTypeOf<Told<ViewPrototype>>().toHaveProperty("viewers");
    expectTypeOf<Told<ViewPrototypeVersions>>().not.toHaveProperty("viewers");
  });
});
