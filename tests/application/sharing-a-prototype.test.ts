import { expect, test } from "vitest";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { createSpace } from "../../src/application/create-space.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { servePrototypeFile } from "../../src/application/serve-prototype-file.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const client = unwrap(parseEmail("client@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));

const page = { path: "index.html", hash: "a".repeat(64), size: 120 };
const style = { path: "css/site.css", hash: "b".repeat(64), size: 40 };
const restyled = { path: "css/site.css", hash: "c".repeat(64), size: 45 };

const notTheirs = { ok: false, error: "prototype-not-found" };
const nothingYet = { ok: false, error: "file-not-found" };

function fileOf({ hash, size }: typeof page, contentType: string) {
  return {
    ok: true,
    value: { kind: "file", file: { hash, size }, contentType },
  };
}

function setup() {
  const store = inMemoryStore();
  const clock = { now: () => new Date("2026-03-01T00:00:00Z") };
  const ids = {
    spaceSlug: () => unwrap(parseSpaceSlug("k3x9q2m7a1b4")),
    prototypeId: () => unwrap(parsePrototypeId("p1aaaaaaaaaa")),
  };
  return {
    store,
    createSpace: createSpace({
      ...store,
      ids,
      clock,
      creators: { includes: () => true },
    }),
    createPrototype: createPrototype({ ...store, ids, clock }),
    prepare: prepareVersion({ ...store, clock }),
    publish: publishVersion({ ...store, clock }),
    grant: grantAccess(store),
    serve: servePrototypeFile(store),
  };
}

test("an owner publishes a prototype, shares it and replaces it; the guest always opens the latest", async () => {
  const app = setup();
  const space = unwrap(
    await app.createSpace.execute({ actor: owner, name: "Landing pages" }),
  );
  const prototype = unwrap(
    await app.createPrototype.execute({
      actor: owner,
      space: space.slug,
      label: "Hero v2",
    }),
  );
  const open = (viewer: typeof owner, path: string) =>
    app.serve.execute({
      visitor: { kind: "person", email: viewer },
      prototypeId: prototype.id,
      path,
    });
  const publish = async (files: readonly (typeof page)[]) => {
    const command = { actor: owner, prototypeId: prototype.id, files };
    for (const { content } of unwrap(await app.prepare.execute(command))) {
      app.store.upload(prototype.id, content);
    }
    return unwrap(await app.publish.execute(command));
  };

  // Nothing to show before the first version, even to the owner.
  expect(await open(owner, "")).toEqual(nothingYet);

  expect((await publish([page, style])).number).toBe(1);
  expect(await open(owner, "")).toMatchObject(
    fileOf(page, "text/html; charset=utf-8"),
  );
  expect(await open(client, "")).toEqual(notTheirs);

  await app.grant.execute({
    actor: owner,
    space: space.slug,
    email: client,
    target: { scope: "prototype", prototypeId: prototype.id },
  });
  expect(await open(client, "")).toMatchObject(
    fileOf(page, "text/html; charset=utf-8"),
  );
  expect(await open(client, "css/site.css")).toMatchObject(
    fileOf(style, "text/css; charset=utf-8"),
  );
  expect(await open(stranger, "")).toEqual(notTheirs);

  // The second version only has one new content to upload.
  const secondCommand = {
    actor: owner,
    prototypeId: prototype.id,
    files: [page, restyled],
  };
  expect(await app.prepare.execute(secondCommand)).toMatchObject({
    ok: true,
    value: [{ content: { hash: restyled.hash, size: restyled.size } }],
  });
  expect((await publish([page, restyled])).number).toBe(2);
  expect(await open(client, "css/site.css")).toMatchObject(
    fileOf(restyled, "text/css; charset=utf-8"),
  );
});
