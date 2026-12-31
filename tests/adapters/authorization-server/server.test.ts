import { once } from "node:events";
import { createServer, request } from "node:http";
import { expect, onTestFinished, test, vi } from "vitest";
import {
  authorizationServer,
  Unguarded,
} from "../../../src/adapters/authorization-server/server.ts";
import { WITHOUT_UNSTORED_KINDS } from "../../../src/adapters/postgres/authorization-adapter.ts";
import { freePort } from "../../run-resources.ts";

// What the server answers on the whole is tested with the application, in
// tests/composition/agents.database.test.ts. Here is what the application
// hands it no request for, and what takes a process of its own.

const ORIGIN = "https://draftbox.example";

// The server on nothing it could find anything in, and where a browser is
// sent, if it is, by what it answers to a request.
async function serving() {
  const reported: unknown[] = [];
  const { answer } = await authorizationServer({
    origin: ORIGIN,
    paths: {
      metadata: "/metadata",
      authorization: "/authorize",
      token: "/token",
      asking: (uid) => `/asking/${uid}`,
      failed: "/failed",
      resource: "/mcp",
    },
    storage: () => ({
      upsert: async () => {},
      find: async () => undefined,
      findByUserCode: async () => undefined,
      findByUid: async () => undefined,
      consume: async () => {},
      destroy: async () => {},
      revokeByGrantId: async () => {},
    }),
    features: WITHOUT_UNSTORED_KINDS,
    signedIn: async () => undefined,
    report: (error) => reported.push(error),
    journal: { record: () => {} },
  });
  const server = createServer((incoming, outgoing) =>
    answer({ incoming, outgoing }),
  );
  const port = await freePort();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(async () => {
    server.close();
    await once(server, "close");
  });
  const ask = (method: string, path: string) =>
    new Promise<{ status: number | undefined; location: string | undefined }>(
      (resolve, reject) => {
        const sent = request(
          { host: "127.0.0.1", port, method, path, agent: false },
          (answer) => {
            answer.resume();
            const { location } = answer.headers;
            resolve({ status: answer.statusCode, location });
          },
        );
        sent.on("error", reject);
        sent.end();
      },
    );
  return { ask, reported };
}

test.each([
  ["who a token is of", "GET", "/me"],
  ["the end of a session", "GET", "/session/end"],
  ["a client that registers", "POST", "/reg"],
  ["a device", "POST", "/device/auth"],
  ["what a token gives", "POST", "/token/introspection"],
  ["the end of a token", "POST", "/token/revocation"],
  ["a request pushed ahead", "POST", "/request"],
])("knows nothing of %s", async (_, method, path) => {
  const { ask } = await serving();

  expect(await ask(method, path)).toMatchObject({ status: 404 });
});

const DISPATCHER = Symbol.for("undici.globalDispatcher.2");

// The library looks once in the life of a process, at the first document
// it reads, for what it guards its reading with: nothing else here reads
// one.
test("reads the document of no client when nothing can keep it to public addresses", async () => {
  const said = vi.spyOn(console, "warn").mockImplementation(() => {});
  // What Node has instead of its own when the environment names a proxy.
  class EnvHttpProxyAgent {}
  const usual = Reflect.get(globalThis, DISPATCHER);
  Reflect.set(globalThis, DISPATCHER, new EnvHttpProxyAgent());
  const read = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", read);
  onTestFinished(() => {
    vi.unstubAllGlobals();
    Reflect.set(globalThis, DISPATCHER, usual);
    said.mockRestore();
  });
  const { ask, reported } = await serving();

  for (const name of ["one", "two"]) {
    const client = encodeURIComponent(`https://agent.example/${name}.json`);
    const sent = await ask("GET", `/authorize?client_id=${client}`);
    expect(sent.location).toBe("/failed");
  }

  expect(read).not.toHaveBeenCalled();
  // Not the fault of the client, as the library has it, and told once,
  // however many ask.
  expect(reported).toEqual([expect.any(Unguarded)]);
  expect(String(reported[0])).toMatch(
    /no document of an agent is read.*NODE_USE_ENV_PROXY/,
  );
});
