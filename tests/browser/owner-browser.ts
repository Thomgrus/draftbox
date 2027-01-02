// What stands for the browser of the owner of a prototype, in front of
// the API of the application on a store in memory.
import { createHash } from "node:crypto";
import { httpApi } from "../../src/adapters/http/api.ts";
import { versionsApiPath } from "../../src/adapters/http/ui/routes.ts";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { createSpace } from "../../src/application/create-space.ts";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../src/application/delete-space.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import {
  makePrivate,
  makePublic,
} from "../../src/application/open-prototype.ts";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import { sweep } from "../../src/application/sweep.ts";
import { viewPrototype } from "../../src/application/view-prototype.ts";
import { viewSpace } from "../../src/application/view-space.ts";
import { type Progress, publish } from "../../src/browser/publication.ts";
import type { SiteFile } from "../../src/browser/site.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
import { contentsOf, parseManifest } from "../../src/domain/version.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { signIn } from "../signed-in.ts";
import { unwrap } from "../unwrap.ts";

const ORIGIN = "https://draftbox.example";
const owner = unwrap(parseEmail("owner@example.com"));
// A stopwatch that no time goes by on.
const stopwatch = { elapsed: () => 0 };
export const PROTOTYPE = unwrap(parsePrototypeId("proto1xxxxxx"));
export const VERSIONS = versionsApiPath(PROTOTYPE);

export const file = (path: string, text: string): SiteFile => ({
  path,
  bytes: new Blob([text]),
});
export const INDEX = file("index.html", "<h1>Hero</h1>");
export const STYLE = file("css/style.css", "h1 { color: teal; }");
export const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

export type Asked = {
  readonly address: string;
  readonly method: string | undefined;
  readonly type: string | null;
  readonly credentials: string | undefined;
};

// What the application answers a request of the browser of owner.
export type Api = (address: string, init: RequestInit) => Promise<Response>;

// What a browser does of a request, but for the ones a test answers
// itself, with the application at hand: undefined leaves the request to
// the browser.
type Answer = (
  address: string,
  init: RequestInit,
  api: Api,
) => Promise<Response | undefined> | Response | undefined;

// The API of the application on a store in memory, with one prototype of
// owner, and what stands for the browser of owner: its fetch sends the
// session to the API as a page of the application does, and sends the
// rest to the storage of the store.
export async function setup(
  answer: Answer = () => undefined,
  // What a wait of that long is: over at once, unless a test holds it.
  waiting: (milliseconds: number) => Promise<unknown> = async () => {},
) {
  const store = inMemoryStore();
  let now = new Date("2026-03-01T00:00:00.000Z");
  const clock = { now: () => now };
  const later = (milliseconds: number) => {
    now = new Date(now.getTime() + milliseconds);
  };
  const ids = {
    spaceSlug: () => unwrap(parseSpaceSlug("space1xxxxxx")),
    prototypeId: () => PROTOTYPE,
  };
  const session = signIn(store, clock);
  const view = viewPrototype(store);
  const api = httpApi({
    resolveSession: session.resolveSession,
    closeSession: session.closeSession,
    origin: ORIGIN,
    report: () => {},
    createSpace: createSpace({
      ...store,
      ids,
      clock,
      creators: { includes: () => true },
    }),
    listMySpaces: listMySpaces(store),
    createPrototype: createPrototype({ ...store, ids, clock }),
    deletePrototype: deletePrototype({ ...store, clock }),
    makePublic: makePublic({ ...store, clock }),
    makePrivate: makePrivate(store),
    publicLinks: store.publicLinks,
    deleteSpace: deleteSpace({ ...store, clock }),
    viewSpace: viewSpace(store),
    viewPrototype: view,
    grantAccess: grantAccess(store),
    revokeAccess: revokeAccess(store),
    prepareVersion: prepareVersion({ ...store, clock }),
    publishVersion: publishVersion({ ...store, clock }),
  });
  const cookie = await session.cookie(owner);
  const application: Api = async (address, init) =>
    api(
      new Request(`${ORIGIN}${address}`, {
        ...init,
        headers: { ...init.headers, cookie, origin: ORIGIN },
      }),
    );
  const asked: Asked[] = [];
  const browser: typeof fetch = async (input, init = {}) => {
    const address = String(input);
    asked.push({
      address,
      method: init.method,
      type: new Headers(init.headers).get("content-type"),
      credentials: init.credentials,
    });
    // A request that is given up fails, as a browser has it.
    init.signal?.throwIfAborted();
    const answered = await answer(address, init, application);
    if (answered !== undefined) return answered;
    if (address.startsWith("/api/")) return application(address, init);
    const bytes = await new Response(init.body).bytes();
    const taken = await store.send(
      { url: address, method: "PUT", headers: {} },
      bytes,
    );
    return new Response(null, { status: taken ? 200 : 412 });
  };
  const call = (path: string, body: unknown) =>
    browser(path, { method: "POST", body: JSON.stringify(body) });
  await call("/api/spaces", { name: "Clients" });
  await call("/api/spaces/space1xxxxxx/prototypes", { label: "Hero" });
  asked.length = 0;

  const told: Progress[] = [];
  const waited: number[] = [];
  const cancelling = new AbortController();
  return {
    store,
    asked,
    fetch: browser,
    told,
    waited,
    // Has a sweep start removing the contents of these files, which no
    // version uses, and fail at the storage: the application is
    // removing them until a sweep ends it.
    async removing(site: readonly SiteFile[]) {
      const files = await Promise.all(
        site.map(async ({ path, bytes }) => ({
          path,
          hash: hashOf(await bytes.text()),
          size: bytes.size,
        })),
      );
      await call(`${VERSIONS}/prepare`, { files });
      asked.length = 0;
      for (const content of contentsOf(unwrap(parseManifest(files)))) {
        store.upload(PROTOTYPE, content);
      }
      later(LIMITS.uploadTime + LIMITS.sweepMargin);
      const failing = sweep({
        ...store,
        files: {
          ...store.files,
          remove: () => Promise.reject(new Error("storage is down")),
        },
        clock,
        stopwatch,
      });
      await failing.execute();
    },
    // A sweep that ends the removal, once the first one had its time.
    async removed() {
      store.age(LIMITS.removalTime);
      await sweep({ ...store, clock, stopwatch }).execute();
    },
    cancel: () => cancelling.abort(),
    publish: (site: readonly SiteFile[], versions = VERSIONS) =>
      publish(site, {
        fetch: browser,
        versions,
        signal: cancelling.signal,
        tell: (progress) => told.push(progress),
        wait: async (milliseconds, given) => {
          given?.throwIfAborted();
          waited.push(milliseconds);
          await Promise.race([
            waiting(milliseconds),
            new Promise((_, reject) => {
              given?.addEventListener("abort", reject);
            }),
          ]);
        },
      }),
    async versions() {
      const viewed = await view.execute({
        actor: owner,
        prototypeId: PROTOTYPE,
      });
      return unwrap(viewed).versions.map(({ number, files, size }) => ({
        number,
        files,
        size,
      }));
    },
  };
}
