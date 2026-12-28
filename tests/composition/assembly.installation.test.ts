import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer as createEncryptedServer } from "node:https";
import { connect, createServer } from "node:net";
import { Client } from "pg";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { assemble, run } from "../../src/composition/assembly.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { certificate, startProvider } from "../adapters/oidc/provider.ts";
import { LET_GO } from "../adapters/postgres/fresh.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";
import { APP, environment, OWNER, PROTOTYPES, relay } from "./installation.ts";

let world: Awaited<ReturnType<typeof startProvider>>;

beforeAll(async () => {
  world = await startProvider();
});

afterAll(async () => {
  await world.stop();
  // What it creates would add up over the runs of Stryker on one database,
  // until the owner has too many spaces and the tests fail whatever changed.
  const database = new Client({ connectionString: inject("databaseUrl") });
  await database.connect();
  await database.query("TRUNCATE spaces CASCADE");
  await database.end();
});

const GUEST = "guest@example.com";
const PAGE = "<h1>Hero</h1>";
const BYTES = new TextEncoder().encode(PAGE);
const page = {
  path: "index.html",
  hash: createHash("sha256").update(BYTES).digest("hex"),
  size: BYTES.length,
};

// What a browser says when someone goes to an address.
const VISIT = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

// The name and value of the cookie an answer sets whose name starts so.
function kept(response: Response, name: string) {
  return (
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";", 1).join(""))
      .find((pair) => pair.startsWith(name)) ?? ""
  );
}

function to(response: Response) {
  return new URL(response.headers.get("location") ?? "", APP).href;
}

// The application of an installation that differs from the one of this
// run by different, and what it reported.
async function installation(different: Record<string, string> = {}) {
  const env = { ...(await environment(world.issuer)), ...different };
  const reported: unknown[] = [];
  const application = await assemble(unwrap(parseConfig(env)), (error) =>
    reported.push(error),
  );
  const ask = (url: string, headers: Record<string, string> = {}) =>
    application.answer(new Request(url, { headers }));
  // Signs in with the provider, from an answer that sends there, and
  // gives the answer that the application has for who comes back.
  async function prove(sent: Response, email: string, cookies: string[]) {
    const back = await world.prove(to(sent), { email });
    return ask(`${APP}/sign-in/callback?${back}`, {
      cookie: [kept(sent, "__Host-sign-in="), ...cookies].join("; "),
    });
  }
  // The Cookie header of a browser where someone signed in.
  async function signedIn(email: string) {
    const returned = await prove(await ask(`${APP}/sign-in`), email, []);
    return kept(returned, "__Host-session=");
  }
  async function call(
    cookie: string,
    method: string,
    path: string,
    body?: unknown,
  ) {
    return application.answer(
      new Request(`${APP}${path}`, {
        method,
        headers: { cookie, origin: APP, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }
  return { ...application, reported, ask, prove, signedIn, call };
}

describe("assemble", () => {
  test("the home page loads its styles and its icon from the application", async () => {
    const { ask, close } = await installation();

    const home = await (await ask(`${APP}/`)).text();
    const [, styles] = /<link rel="stylesheet" href="([^"]+)"/.exec(home) ?? [];
    const [, icon] = /<link rel="icon" [^>]*href="([^"]+)"/.exec(home) ?? [];
    const sheet = await ask(`${APP}${styles}`);
    const image = await ask(`${APP}${icon}`);
    await close();

    expect(sheet.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(await sheet.text()).toContain("@layer base");
    expect(image.headers.get("content-type")).toBe(
      "image/svg+xml; charset=utf-8",
    );
    expect(await image.text()).toContain("<svg");
  });

  test("an owner signs in, publishes a prototype and shares it; the guest signs in on the way to it and reads it", async () => {
    const { reported, ask, prove, signedIn, call, close } =
      await installation();
    const owner = await signedIn(OWNER);
    const json = async (response: Promise<Response>) =>
      JSON.parse(await (await response).text());

    const space = await json(
      call(owner, "POST", "/api/spaces", { name: "Landing" }),
    );
    const prototype = await json(
      call(owner, "POST", `/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      }),
    );
    const versions = `/api/prototypes/${prototype.id}/versions`;
    const prepared = await json(
      call(owner, "POST", `${versions}/prepare`, { files: [page] }),
    );
    const { url, method, headers } = prepared.missing[0].upload;
    const sent = await fetch(url, { method, headers, body: BYTES });
    const published = await call(owner, "POST", versions, { files: [page] });
    const shared = await call(
      owner,
      "PUT",
      `/api/spaces/${space.slug}/viewers/${GUEST}`,
    );
    const visit = await ask(`https://${prototype.id}.${PROTOTYPES}/`, VISIT);
    const asked = await ask(to(visit));
    const returned = await prove(asked, GUEST, [
      kept(asked, "__Host-pass-wanted="),
    ]);
    const back = await ask(to(returned), {
      ...VISIT,
      cookie: kept(visit, "__Host-pass-"),
    });
    const arrived = await ask(to(back), {
      cookie: kept(back, "__Host-prototype-session="),
    });
    await close();

    expect(sent.status).toBe(200);
    expect(published.status).toBe(200);
    expect(shared.status).toBe(204);
    expect(arrived.status).toBe(200);
    expect(await arrived.text()).toBe(PAGE);
    expect(reported).toEqual([]);
  });

  test("answers nothing more once it is closed, and tells why", async () => {
    const { reported, signedIn, call, close } = await installation();
    const owner = await signedIn(OWNER);

    await close();
    const response = await call(owner, "GET", "/api/spaces");

    expect(response.status).toBe(500);
    expect(reported).toEqual([expect.any(Error)]);
  });

  test("tells an orchestrator that it can serve while the database answers, and only that it runs once the database is gone", async () => {
    const { reported, ask, close } = await installation();
    const instance = "http://10.0.0.7:8080";

    const before = await ask(`${instance}/readyz`);
    await close();
    const after = await ask(`${instance}/readyz`);
    const live = await ask(`${instance}/livez`);

    expect(before.status).toBe(200);
    expect(after.status).toBe(503);
    expect(live.status).toBe(200);
    expect(reported).toEqual([expect.any(Error)]);
  });

  test("tells an orchestrator that it cannot serve when the database is silent, without waiting for it", async () => {
    const database = await relay(new URL(inject("databaseUrl")));
    const { reported, ask, close } = await installation({
      DATABASE_URL: database.url,
    });
    onTestFinished(close);
    onTestFinished(database.close);
    database.silence();
    // Once the connection it kept is gone: a new one is silent.
    await vi.waitFor(() => expect(reported).not.toEqual([]));
    const before = performance.now();
    const ready = await ask(`${APP}/readyz`);

    expect(ready.status).toBe(503);
    // Well under how long the database has to take a connection.
    expect(performance.now() - before).toBeLessThan(5_000);
  });

  test("fails when the database does not answer", async () => {
    const nowhere = `postgres://postgres:postgres@127.0.0.1:${await freePort()}/postgres`;

    await expect(installation({ DATABASE_URL: nowhere })).rejects.toMatchObject(
      { code: "ECONNREFUSED", port: Number(new URL(nowhere).port) },
    );
  });

  test("fails when the identity provider does not answer", async () => {
    const nowhere = `https://127.0.0.1:${await freePort()}`;

    await expect(
      installation({ DRAFTBOX_OIDC_ISSUER: nowhere }),
    ).rejects.toMatchObject({ cause: { code: "ECONNREFUSED" } });
  });
});

// The application of this run answering at a port of this machine, and
// how many connections it holds to the database.
async function listening(taken?: number, drain = 0) {
  const name = `draftbox-${randomUUID()}`;
  const env = await environment(world.issuer);
  const url = new URL(env.DATABASE_URL);
  url.searchParams.set("application_name", name);
  const config = parseConfig({ ...env, DATABASE_URL: url.href });
  const port = taken ?? (await freePort());
  const reported: unknown[] = [];
  const other = new Client({ connectionString: inject("databaseUrl") });
  await other.connect();
  onTestFinished(() => other.end());
  async function connections() {
    const { rows } = await other.query(
      "SELECT pid FROM pg_stat_activity WHERE application_name = $1",
      [name],
    );
    return rows.length;
  }
  const start = () =>
    run(
      unwrap(config),
      { host: "127.0.0.1", port },
      { drain, grace: 5_000, report: (error) => reported.push(error) },
    );
  return { port, reported, connections, start };
}

// Everything a server sends back on a connection until it closes it.
function answerOn(socket: ReturnType<typeof connect>) {
  return new Promise<string>((resolve, reject) => {
    let got = "";
    socket.on("data", (chunk) => {
      got += chunk;
    });
    socket.once("end", () => resolve(got));
    socket.once("error", reject);
  });
}

describe("run", () => {
  test("lets a request under way finish, with the database, when it stops", async () => {
    const signIn = await installation();
    const owner = await signIn.signedIn(OWNER);
    await signIn.close();
    const { port, reported, connections, start } = await listening();
    const { stop } = await start();
    const body = JSON.stringify({ name: "Landing" });
    const socket = connect(port, "127.0.0.1");
    onTestFinished(() => void socket.destroy());
    const answer = answerOn(socket);
    socket.write(
      [
        "POST /api/spaces HTTP/1.1",
        `Host: ${new URL(APP).host}`,
        `Origin: ${APP}`,
        `Cookie: ${owner}`,
        "Content-Type: application/json",
        `Content-Length: ${body.length}`,
        "",
        "",
      ].join("\r\n"),
    );
    // Long enough for the server to have begun reading the request.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const during = await connections();

    const stopped = stop();
    socket.write(body);

    expect((await answer).split("\r\n", 1)).toEqual(["HTTP/1.1 201 Created"]);
    await stopped;
    expect(during).toBeGreaterThan(0);
    await expect.poll(connections, LET_GO).toBe(0);
    expect(reported).toEqual([]);
  });

  test("answers a request that has no body and tells no length", async () => {
    const signIn = await installation();
    const owner = await signIn.signedIn(OWNER);
    await signIn.close();
    const { port, reported, start } = await listening();
    const { stop } = await start();
    onTestFinished(stop);
    const socket = connect(port, "127.0.0.1");
    onTestFinished(() => void socket.destroy());
    const answer = answerOn(socket);

    socket.write(
      [
        "DELETE /api/spaces/k3x9q2m7a1b4/viewers/guest@example.com HTTP/1.1",
        `Host: ${new URL(APP).host}`,
        `Origin: ${APP}`,
        `Cookie: ${owner}`,
        "Connection: close",
        "",
        "",
      ].join("\r\n"),
    );

    // The space does not exist: what matters is that the request is read.
    expect((await answer).split("\r\n", 1)).toEqual(["HTTP/1.1 404 Not Found"]);
    expect(reported).toEqual([]);
  });

  test("tells an agent where to ask to act for someone, under the name of the installation, and keeps what it is asked nowhere but in the database", async () => {
    // The library says so on the console when it keeps things in memory.
    const said = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => void said.mockRestore());
    const { port, reported, start } = await listening();
    const { stop } = await start();
    onTestFinished(stop);
    const socket = connect(port, "127.0.0.1");
    onTestFinished(() => void socket.destroy());
    const answer = answerOn(socket);

    socket.write(
      [
        "GET /.well-known/oauth-authorization-server HTTP/1.1",
        `Host: ${new URL(APP).host}`,
        "Connection: close",
        "",
        "",
      ].join("\r\n"),
    );

    const [head = "", body = ""] = (await answer).split("\r\n\r\n");
    expect(head.split("\r\n", 1)).toEqual(["HTTP/1.1 200 OK"]);
    expect(body).toContain(`"issuer":"${APP}"`);
    expect(body).toContain(`"token_endpoint":"${APP}/oauth/token"`);
    expect(said.mock.calls).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("reads the document of no client on this machine, which any client could name to have it ask there", async () => {
    const at = await freePort();
    const document = `https://127.0.0.1:${at}/client.json`;
    let asked = 0;
    const publisher = createEncryptedServer(
      await certificate(),
      (_, answer) => {
        asked += 1;
        answer.setHeader("content-type", "application/json");
        answer.end(
          JSON.stringify({
            client_id: document,
            redirect_uris: ["https://agent.example/callback"],
            token_endpoint_auth_method: "none",
          }),
        );
      },
    );
    publisher.listen(at, "127.0.0.1");
    await once(publisher, "listening");
    onTestFinished(() => {
      publisher.closeAllConnections();
      publisher.close();
    });
    const { port, start } = await listening();
    const { stop } = await start();
    onTestFinished(stop);
    const socket = connect(port, "127.0.0.1");
    onTestFinished(() => void socket.destroy());
    const answer = answerOn(socket);
    const reached = await fetch(document);

    socket.write(
      [
        `GET /oauth/authorize?${new URLSearchParams({
          client_id: document,
          redirect_uri: "https://agent.example/callback",
          response_type: "code",
          scope: "read",
          code_challenge: "c".repeat(43),
          code_challenge_method: "S256",
        })} HTTP/1.1`,
        `Host: ${new URL(APP).host}`,
        "Connection: close",
        "",
        "",
      ].join("\r\n"),
    );

    expect(await answer).toMatch(/\r\nlocation: \/agents\/requests\r\n/i);
    // This test alone was answered.
    expect(reached.status).toBe(200);
    expect(asked).toBe(1);
  });

  test("says that it cannot serve once it stops, and goes on answering until its drain is over", async () => {
    const drain = 1_000;
    const { port, start } = await listening(undefined, drain);
    const { stop } = await start();
    const status = async (path: string) =>
      (await fetch(`http://127.0.0.1:${port}${path}`)).status;
    const ready = await status("/readyz");
    const before = performance.now();

    const stopped = stop();
    const during = [await status("/readyz"), await status("/livez")];
    await stopped;

    expect(ready).toBe(200);
    expect(during).toEqual([503, 200]);
    // A timer may fire a hair early.
    expect(performance.now() - before).toBeGreaterThanOrEqual(drain - 5);
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({
      cause: { code: "ECONNREFUSED" },
    });
  });

  test("stops once, however many times it is told to", async () => {
    const { port, start } = await listening();
    const { stop } = await start();

    const [first, second] = [stop(), stop()];
    await first;

    expect(second).toBe(first);
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toMatchObject({
      cause: { code: "ECONNREFUSED" },
    });
  });

  test("fails at a port that is taken, and keeps no connection to the database", async () => {
    const holder = createServer();
    holder.listen(0, "127.0.0.1");
    await once(holder, "listening");
    onTestFinished(() => void holder.close());
    const address = holder.address();
    if (address === null || typeof address === "string") throw new Error();
    const { connections, start } = await listening(address.port);

    await expect(start()).rejects.toMatchObject({ code: "EADDRINUSE" });

    await expect.poll(connections, LET_GO).toBe(0);
  });
});
