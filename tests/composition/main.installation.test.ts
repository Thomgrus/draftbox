import { spawn } from "node:child_process";
import { once } from "node:events";
import { rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  onTestFinished,
  test,
} from "vitest";
import { certificate, startProvider } from "../adapters/oidc/provider.ts";
import { freePort, temporaryDirectory } from "../run-resources.ts";
import { APP, environment } from "./installation.ts";

let world: Awaited<ReturnType<typeof startProvider>>;
let directory: string;
// The file of the certificate that the provider answers with.
let trusted: string;

beforeAll(async () => {
  world = await startProvider();
  directory = await temporaryDirectory("draftbox-main-");
  trusted = join(directory, "provider.pem");
  await writeFile(trusted, (await certificate()).cert);
});

afterAll(async () => {
  await world.stop();
  await rm(directory, { recursive: true, force: true });
});

// Runs the application as an installation does, with nothing in its
// environment but what is given, until the test ends.
async function run(different: Record<string, string | undefined>) {
  const port = await freePort();
  const child = spawn(process.execPath, ["dist/composition/main.js"], {
    env: {
      ...(await environment(world.issuer)),
      PORT: String(port),
      NODE_EXTRA_CA_CERTS: trusted,
      ...different,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const ended = once(child, "close").then(([code, signal]) => ({
    code,
    signal,
  }));
  // Resolves once it says that it answers; fails if it ends first.
  const answers = () =>
    Promise.race([
      new Promise<void>((resolve) => {
        child.stdout.on("data", () => {
          if (said.out.includes("\n")) resolve();
        });
      }),
      ended.then(() => {
        throw new Error(`ended before it answered: ${said.error}`);
      }),
    ]);
  // The status it answers with to a request for a path of the application.
  const ask = (path: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      request(
        { port, path, headers: { host: new URL(APP).host } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      )
        .on("error", reject)
        .end();
    });
  onTestFinished(() => void child.kill("SIGKILL"));
  return { child, port: String(port), said, ended, answers, ask };
}

describe("main", () => {
  test("answers at the port it is given, and once told to stop says that it cannot serve for the time it is given to", async () => {
    const { child, said, ended, answers, ask } = await run({
      DRAFTBOX_DRAIN_SECONDS: "2",
    });

    await answers();
    const status = await ask("/api/session");
    const ready = await ask("/readyz");
    child.kill("SIGTERM");
    // Until the signal is taken.
    let stopping = ready;
    while (stopping === ready) stopping = await ask("/readyz");
    const after = await ask("/api/session");

    expect(status).toBe(401);
    expect(ready).toBe(200);
    expect(stopping).toBe(503);
    expect(after).toBe(401);
    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said).toEqual({ out: `draftbox answers at ${APP}\n`, error: "" });
  });

  test("stops once when two signals tell it to stop", async () => {
    const { child, said, ended, answers } = await run({});

    await answers();
    child.kill("SIGTERM");
    child.kill("SIGINT");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said.error).toBe("");
  });

  test("ends at once when the signal that stops it comes again", async () => {
    const { child, port, ended, answers } = await run({});
    await answers();
    // A request that stays under way, which a stop waits for.
    const socket = connect(Number(port), "127.0.0.1");
    onTestFinished(() => void socket.destroy());
    socket.write("GET /api/session HTTP/1.1\r\n");
    const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
    await pause();

    child.kill("SIGTERM");
    await pause();
    const waiting = child.exitCode === null && child.signalCode === null;
    child.kill("SIGTERM");

    expect(waiting).toBe(true);
    expect(await ended).toEqual({ code: null, signal: "SIGTERM" });
  });

  test.each([
    ["DATABASE_URL", "missing-database-url"],
    ["PORT", "missing-port"],
  ])("does not start without %s, and tells why", async (name, error) => {
    const { said, ended } = await run({ [name]: undefined });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said).toEqual({
      out: "",
      error: `draftbox cannot start: ${error}\n`,
    });
  });

  test("does not start with a drain that is no number of seconds, and tells why", async () => {
    const { said, ended } = await run({ DRAFTBOX_DRAIN_SECONDS: "5s" });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said).toEqual({
      out: "",
      error: "draftbox cannot start: invalid-drain\n",
    });
  });

  test("does not start at a port that is taken, and tells why", async () => {
    const first = await run({});
    await first.answers();

    const { said, ended } = await run({ PORT: first.port });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toMatch(/^draftbox cannot start: .*EADDRINUSE/s);
    first.child.kill("SIGTERM");
    await first.ended;
  });

  test("does not start when the identity provider does not answer", async () => {
    const nowhere = `https://127.0.0.1:${await freePort()}`;
    const { said, ended } = await run({ DRAFTBOX_OIDC_ISSUER: nowhere });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.out).toBe("");
    expect(said.error).toMatch(/^draftbox cannot start: .*ECONNREFUSED/s);
  });
});
