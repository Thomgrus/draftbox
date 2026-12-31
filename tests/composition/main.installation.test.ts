import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, rm, writeFile } from "node:fs/promises";
import { type IncomingMessage, request } from "node:http";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";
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
import { certificate, startProvider } from "../adapters/oidc/provider.ts";
import { freePort, temporaryDirectory } from "../run-resources.ts";
import {
  APP,
  environment,
  LOADED,
  OWNER,
  PRELOAD,
  PROTOTYPES,
  recordsOf,
  relay,
  UNHANDLED,
} from "./installation.ts";
import {
  MARGIN,
  otlpReceiver,
  PATIENCE,
  sendingTo,
  UNANSWERED_FOR_A_MINUTE,
} from "./otlp-receiver.ts";

// The kind of a span that answers a request, as OTLP numbers it.
const SERVER = 2;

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
  const child = spawn(
    process.execPath,
    [...PRELOAD, "dist/composition/main.js"],
    {
      env: {
        ...(await environment(world.issuer)),
        PORT: String(port),
        NODE_EXTRA_CA_CERTS: trusted,
        ...different,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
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
  // Whether it wrote, in a line written to its end, that it answers.
  const answered = () =>
    recordsOf(said.out.slice(0, said.out.lastIndexOf("\n") + 1)).some(
      (record) =>
        typeof record === "object" &&
        record !== null &&
        "msg" in record &&
        record.msg === "draftbox answers",
    );
  // Resolves once it says that it answers; fails if it ends first.
  const answers = () =>
    Promise.race([
      new Promise<void>((resolve) => {
        child.stdout.on("data", () => {
          if (answered()) resolve();
        });
      }),
      ended.then(() => {
        throw new Error(`ended before it answered: ${said.out}${said.error}`);
      }),
    ]);
  // What it answers to a request for a path of the application: its
  // status and its headers.
  const exchange = (path: string, headers: Record<string, string> = {}) =>
    new Promise<IncomingMessage>((resolve, reject) => {
      request(
        { port, path, headers: { host: new URL(APP).host, ...headers } },
        (response) => {
          response.resume();
          resolve(response);
        },
      )
        .on("error", reject)
        .end();
    });
  // The status it answers with to a request for a path of the application.
  const ask = async (path: string, headers: Record<string, string> = {}) =>
    (await exchange(path, headers)).statusCode;
  onTestFinished(() => void child.kill("SIGKILL"));
  return { child, port: String(port), said, ended, answers, ask, exchange };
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
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      { level: "info", msg: "draftbox answers", origin: APP },
    ]);
  });

  test("ends with what is thrown and caught nowhere, written as a record", async () => {
    const { child, said, ended, answers } = await run({
      NODE_OPTIONS: `--import=${UNHANDLED}`,
    });
    await answers();

    child.kill("SIGUSR2");

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      { msg: "draftbox answers" },
      {
        level: "fatal",
        msg: "draftbox fails",
        err: { type: "Error", message: "nothing awaits this" },
      },
    ]);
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

  test("writes nothing less severe than the level it is given", async () => {
    const { child, said, ended, ask } = await run({
      DRAFTBOX_LOG_LEVEL: "warn",
    });
    // Nothing tells when it answers: it is asked until it does.
    for (;;) {
      const status = await ask("/readyz").catch(() => undefined);
      if (status === 200) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    child.kill("SIGTERM");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said).toEqual({ out: "", error: "" });
  });

  test.each([
    [{ DATABASE_URL: undefined }, "missing-database-url"],
    [{ PORT: undefined }, "missing-port"],
    [{ DRAFTBOX_DRAIN_SECONDS: "5s" }, "invalid-drain"],
    [{ DRAFTBOX_LOG_LEVEL: "loud" }, "invalid-log-level"],
    [{ OTEL_CONFIG_FILE: "/etc/otel.yaml" }, "unsupported-otel-config-file"],
  ])("does not start with %o, and tells why", async (different, error) => {
    const { said, ended } = await run(different);

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      { level: "fatal", msg: "draftbox cannot start", err: error },
    ]);
  });

  test("does not start at a port that is taken, and tells why", async () => {
    const first = await run({});
    await first.answers();

    const { said, ended } = await run({ PORT: first.port });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      {
        level: "fatal",
        msg: "draftbox cannot start",
        err: { code: "EADDRINUSE" },
      },
    ]);
    first.child.kill("SIGTERM");
    await first.ended;
  });

  test("does not start when the identity provider does not answer", async () => {
    const nowhere = `https://127.0.0.1:${await freePort()}`;
    const { said, ended } = await run({ DRAFTBOX_OIDC_ISSUER: nowhere });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      {
        level: "fatal",
        msg: "draftbox cannot start",
        err: { cause: { code: "ECONNREFUSED" } },
      },
    ]);
  });
});

describe("main, with telemetry", () => {
  test("sends a trace of each request it answers, by its route, with its queries and none of their values nor who sent it, and its metrics, once it stops", async () => {
    const receiver = await otlpReceiver();
    const { child, said, ended, answers, ask } = await run(sendingTo(receiver));
    // A session that the application looks for, by what it stores of it.
    const token = randomBytes(32).toString("base64url");
    const stored = createHash("sha256").update(token).digest("hex");
    await answers();

    const session = await ask("/api/session", {
      cookie: `__Host-session=${token}`,
      authorization: "Bearer secret-of-the-authorization",
      forwarded: "for=198.51.100.9;proto=https",
      "user-agent": "Mozilla/5.0 (visitor-of-the-application)",
    });
    const callback = await ask(
      "/sign-in/callback?code=secret-of-the-code&state=secret-of-the-state&email=visitor%40example.org",
      { "x-forwarded-for": "203.0.113.7" },
    );
    // What a form of a prototype sends, at the address of a prototype.
    const filled = await ask(
      "/visitor-of-a-prototype/contact.html?email=visitor%40example.org&name=Visitor+of+a+prototype",
      { host: `landing.${PROTOTYPES}` },
    );
    const page = await ask("/spaces/landing");
    const listed = await ask("/api/spaces/landing/prototypes");
    const nowhere = await ask("/nowhere-of-a-visitor");
    child.kill("SIGTERM");

    expect([session, callback, filled, page, listed, nowhere]).toEqual([
      401, 400, 404, 404, 401, 404,
    ]);
    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said.error).toBe("");
    const spans = receiver.spans();
    const answered = spans.find(
      (span) => span.attributes["http.route"] === "/api/session",
    );
    expect(answered).toMatchObject({
      service: "draftbox",
      scope: "@opentelemetry/instrumentation-http",
      attributes: { "http.response.status_code": 401 },
    });
    expect(spans).toContainEqual(
      expect.objectContaining({
        service: "draftbox",
        scope: "@opentelemetry/instrumentation-pg",
        traceId: answered?.traceId,
        attributes: expect.objectContaining({
          "db.query.text": expect.stringContaining("$1"),
        }),
      }),
    );
    // A request that no route answers is named by its method alone.
    const served = spans.filter((span) => span.kind === SERVER);
    expect(
      served.map(({ name, attributes }) => [
        name,
        attributes["http.route"],
        attributes["http.response.status_code"],
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["GET /api/session", "/api/session", 401],
        ["GET /sign-in/callback", "/sign-in/callback", 400],
        ["GET /*", "/*", 404],
        ["GET /spaces/:slug", "/spaces/:slug", 404],
        [
          "GET /api/spaces/:slug/prototypes",
          "/api/spaces/:slug/prototypes",
          401,
        ],
        ["GET", undefined, 404],
      ]),
    );
    expect(served).toHaveLength(6);
    for (const span of served) {
      expect(span.attributes).not.toHaveProperty("url.path");
      expect(span.attributes).not.toHaveProperty("url.query");
    }
    expect(
      new Set(
        receiver
          .points()
          .filter((point) => point.name === "http.server.request.duration")
          .map((point) => point.attributes["http.route"]),
      ),
    ).toEqual(
      new Set([
        "/*",
        "/api/session",
        "/api/spaces/:slug/prototypes",
        "/sign-in/callback",
        "/spaces/:slug",
        undefined,
      ]),
    );
    for (const secret of [
      token,
      stored,
      "secret-of-",
      "198.51.100.9",
      "203.0.113.7",
      "visitor-of-the-application",
      "visitor%40example.org",
      "visitor@example.org",
      "Visitor+of+a+prototype",
      "visitor-of-a-prototype",
      "nowhere-of-a-visitor",
      PROTOTYPES,
    ]) {
      expect(receiver.text()).not.toContain(secret);
    }
    expect(Object.keys(answered?.resource ?? {}).sort()).toEqual([
      "process.runtime.name",
      "process.runtime.version",
      "service.instance.id",
      "service.name",
      "telemetry.sdk.language",
      "telemetry.sdk.name",
      "telemetry.sdk.version",
    ]);
    // pg names its pool in its metrics, which keep no such attribute.
    expect(receiver.points()).toContainEqual(
      expect.objectContaining({ name: "db.client.connection.count" }),
    );
    expect(
      receiver.points().flatMap((point) => Object.keys(point.attributes)),
    ).not.toContain("db.client.connection.pool.name");
  });

  test("sends each record it writes, with the trace of the request it is written for, and nothing of who sent that request", async () => {
    const receiver = await otlpReceiver();
    const database = await relay(new URL(inject("databaseUrl")));
    const { child, said, ended, answers, ask } = await run({
      ...sendingTo(receiver),
      DATABASE_URL: database.url,
    });
    const token = randomBytes(32).toString("base64url");
    await answers();

    database.close();
    const status = await ask(
      "/spaces/space-of-a-visitor?email=visitor%40example.org",
      {
        cookie: `__Host-session=${token}`,
        forwarded: "for=198.51.100.9;proto=https",
        "x-forwarded-for": "203.0.113.7",
        "user-agent": "Mozilla/5.0 (visitor-of-the-application)",
      },
    );
    child.kill("SIGTERM");

    expect(status).toBe(500);
    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said.error).toBe("");
    const served = receiver.spans().filter((span) => span.kind === SERVER);
    expect(served).toMatchObject([{ name: "GET /spaces/:slug" }]);
    const [{ traceId = "", spanId = "" } = {}] = served;
    expect(recordsOf(said.out)).toContainEqual(
      expect.objectContaining({
        level: "error",
        msg: "draftbox reports an error",
        trace_id: traceId,
        span_id: spanId,
        trace_flags: "01",
        err: expect.objectContaining({ type: "QueryFailure" }),
      }),
    );
    expect(receiver.logs()).toContainEqual(
      expect.objectContaining({
        service: "draftbox",
        scope: "@opentelemetry/instrumentation-pino",
        severityNumber: 17,
        severityText: "error",
        body: "draftbox reports an error",
        traceId,
        spanId,
        attributes: expect.objectContaining({
          "exception.type": "QueryFailure",
        }),
      }),
    );
    expect(receiver.logs()).toContainEqual(
      expect.objectContaining({
        severityNumber: 9,
        severityText: "info",
        body: "draftbox answers",
        attributes: { origin: APP },
      }),
    );
    for (const secret of [
      token,
      "198.51.100.9",
      "203.0.113.7",
      "visitor-of-the-application",
      "visitor%40example.org",
      "visitor@example.org",
      "space-of-a-visitor",
    ]) {
      expect(receiver.text()).not.toContain(secret);
      expect(said.out).not.toContain(secret);
    }
  });

  test("writes what OpenTelemetry tells of itself as JSON lines alone, once for each failure to send, when it cannot send", async () => {
    const nowhere = `http://127.0.0.1:${await freePort()}`;
    const { child, said, ended, answers, ask } = await run({
      ...sendingTo({ endpoint: nowhere }),
      // It sends at once, and gives up soon.
      OTEL_BLRP_SCHEDULE_DELAY: "100",
      OTEL_BSP_SCHEDULE_DELAY: "100",
      OTEL_EXPORTER_OTLP_TIMEOUT: "500",
    });
    const written = () => said.out.split("\n").length;
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    await answers();

    await ask("/api/session");
    await pause(1_500);
    const soon = written();
    await pause(3_000);
    const later = written();
    child.kill("SIGTERM");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said.error).toBe("");
    // Its record that it answers and, of what it failed to send, at least
    // that record and the span of the request.
    expect(soon).toBeGreaterThanOrEqual(3);
    expect(later).toBe(soon);
    const records = recordsOf(said.out);
    const answered = expect.objectContaining({ msg: "draftbox answers" });
    expect(records).toContainEqual(answered);
    const told = records.filter((record) => !answered.asymmetricMatch(record));
    expect(told).toContainEqual(
      expect.objectContaining({ msg: expect.stringContaining("ECONNREFUSED") }),
    );
    for (const record of told) {
      expect(record).toMatchObject({ level: "error", args: [] });
    }
  });

  test("writes what OpenTelemetry tells of itself at the level OTEL_LOG_LEVEL says, as JSON lines alone, and sends none of it", async () => {
    const receiver = await otlpReceiver();
    const { child, said, ended, answers } = await run({
      ...sendingTo(receiver),
      OTEL_LOG_LEVEL: "debug",
    });
    await answers();

    child.kill("SIGTERM");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toContainEqual(
      expect.objectContaining({ level: "debug", args: expect.any(Array) }),
    );
    expect(receiver.logs().map((record) => record.body)).toEqual([
      "draftbox answers",
    ]);
  });

  test("sends what it holds before it ends on what is thrown and caught nowhere", async () => {
    const receiver = await otlpReceiver();
    const { child, said, ended, answers } = await run({
      ...sendingTo(receiver),
      NODE_OPTIONS: `--import=${UNHANDLED}`,
    });
    await answers();

    child.kill("SIGUSR2");

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      { msg: "draftbox answers" },
      { level: "fatal", msg: "draftbox fails" },
    ]);
    expect(receiver.logs()).toContainEqual(
      expect.objectContaining({ severityNumber: 21, body: "draftbox fails" }),
    );
    expect(receiver.metrics()).not.toEqual([]);
  });

  test("sends what it holds before it ends on what stops it from starting", async () => {
    const receiver = await otlpReceiver();
    const nowhere = `https://127.0.0.1:${await freePort()}`;
    const { said, ended } = await run({
      ...sendingTo(receiver),
      DRAFTBOX_OIDC_ISSUER: nowhere,
    });

    expect(await ended).toEqual({ code: 1, signal: null });
    expect(said.error).toBe("");
    expect(recordsOf(said.out)).toMatchObject([
      { level: "fatal", msg: "draftbox cannot start" },
    ]);
    expect(receiver.logs()).toContainEqual(
      expect.objectContaining({
        severityNumber: 21,
        body: "draftbox cannot start",
      }),
    );
    expect(receiver.spans()).toContainEqual(
      expect.objectContaining({
        scope: "@opentelemetry/instrumentation-undici",
        status: expect.objectContaining({ code: 2 }),
      }),
    );
  });

  test("stops within its patience when the collector takes what it sends and never answers", async () => {
    const held = new Set<Socket>();
    const collector = createServer((socket) => void held.add(socket));
    collector.listen(0, "127.0.0.1");
    await once(collector, "listening");
    onTestFinished(() => {
      for (const socket of held) socket.destroy();
      collector.close();
    });
    const address = collector.address();
    if (address === null || typeof address === "string") throw new Error();
    const { child, said, ended, answers, ask } = await run({
      ...sendingTo({ endpoint: `http://127.0.0.1:${address.port}` }),
      ...UNANSWERED_FOR_A_MINUTE,
    });
    await answers();
    await ask("/api/session");

    const stopping = performance.now();
    child.kill("SIGTERM");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(performance.now() - stopping).toBeLessThan(PATIENCE + MARGIN);
    expect(held.size).toBeGreaterThan(0);
    expect(said.error).toBe("");
  });

  test("loads nothing of OpenTelemetry unless told where to send", async () => {
    // What it loaded of OpenTelemetry and what it wrote, once it stopped.
    async function stopped(different: Record<string, string>) {
      const loaded = join(directory, `${randomBytes(8).toString("hex")}.txt`);
      const { child, said, ended, answers } = await run({
        NODE_OPTIONS: `--import=${LOADED}`,
        LOADED: loaded,
        ...different,
      });
      await answers();
      child.kill("SIGTERM");
      expect(await ended).toEqual({ code: 0, signal: null });
      const urls = (await readFile(loaded, "utf8")).split("\n");
      return {
        // Besides its API, which does nothing by itself: the library that
        // agents are answered with loads it whether it tells anything or not.
        openTelemetry: urls.filter((url) =>
          /\/(@opentelemetry\/(?!api\/)|import-in-the-middle\/)/.test(url),
        ),
        records: recordsOf(said.out),
      };
    }

    const receiver = await otlpReceiver();
    const told = await stopped(sendingTo(await otlpReceiver()));
    const untold = await stopped({
      OTEL_SERVICE_NAME: "elsewhere",
      OTEL_TRACES_EXPORTER: "console",
      OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${receiver.endpoint}/v1/traces`,
      OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: `${receiver.endpoint}/v1/metrics`,
    });

    expect(told.openTelemetry).not.toEqual([]);
    expect(told.records).toMatchObject([{ msg: "draftbox answers" }]);
    expect(untold.openTelemetry).toEqual([]);
    expect(untold.records).toMatchObject([{ msg: "draftbox answers" }]);
    expect(receiver.text()).toBe("");
  });

  test("sends each signal where its own endpoint says, and none that is turned off", async () => {
    const everything = await otlpReceiver();
    const traces = await otlpReceiver();
    const { child, ended, answers, ask } = await run({
      ...sendingTo(everything),
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${traces.endpoint}/v1/traces`,
      OTEL_METRICS_EXPORTER: "none",
      OTEL_LOGS_EXPORTER: "none",
    });
    await answers();

    await ask("/api/session");
    child.kill("SIGTERM");

    expect(await ended).toEqual({ code: 0, signal: null });
    expect(traces.spans()).toContainEqual(
      expect.objectContaining({
        attributes: expect.objectContaining({ "http.route": "/api/session" }),
      }),
    );
    expect(traces.metrics()).toEqual([]);
    expect(everything.text()).toBe("");
  });

  // Signs in, from a request to /sign-in to the one the provider sends
  // back to, each with the headers given, and gives what was sent of it.
  async function signIn(
    different: Record<string, string>,
    first: Record<string, string>,
    back: Record<string, string>,
  ) {
    const receiver = await otlpReceiver();
    const { child, said, ended, exchange } = await run({
      ...sendingTo(receiver),
      ...different,
    });
    // Asked and not read in what it writes, which a level may leave out.
    await vi.waitFor(() => exchange("/livez"), { timeout: 20_000 });
    const before = world.redeeming().length;

    const sent = await exchange("/sign-in", first);
    const cookie = (sent.headers["set-cookie"] ?? [])
      .map((each) => each.split(";", 1).join(""))
      .filter((pair) => pair.startsWith("__Host-sign-in="));
    const location = new URL(sent.headers.location ?? "", APP).href;
    const answer = await world.prove(location, { email: OWNER });
    const returned = await exchange(`/sign-in/callback?${answer}`, {
      ...back,
      cookie: cookie.join("; "),
    });
    child.kill("SIGTERM");

    expect(returned.statusCode).toBe(303);
    expect(await ended).toEqual({ code: 0, signal: null });
    const spans = receiver.spans();
    const served = (path: string) =>
      spans.find((span) => span.attributes["http.route"] === path);
    return {
      spans,
      written: recordsOf(said.out),
      sent: receiver.logs(),
      text: said.out + receiver.text(),
      first: served("/sign-in"),
      back: served("/sign-in/callback"),
      redeeming: world.redeeming().slice(before),
    };
  }

  test("writes who gets in and sends it, naming nobody, whatever the level of the rest", async () => {
    const signedIn = await signIn({ DRAFTBOX_LOG_LEVEL: "error" }, {}, {});

    expect(signedIn.written).toMatchObject([
      { level: "info", event: "authn_login_success", msg: "someone signed in" },
    ]);
    expect(signedIn.sent).toMatchObject([
      {
        body: "someone signed in",
        attributes: { event: "authn_login_success" },
        traceId: signedIn.back?.traceId,
      },
    ]);
    expect(signedIn.text).not.toContain(OWNER);
  });

  const CALLER = {
    trace: "4bf92f3577b34da6a3ce929d0e0e4736",
    span: "00f067aa0ba902b7",
  };
  const BAGGAGE = "secret-of-the-caller=1";

  test.each([{}, { OTEL_PROPAGATORS: "," }])(
    "traces every request with a trace of its own, whatever the caller says, and passes no trace on, with %o",
    async (different) => {
      const signedIn = await signIn(
        different,
        {
          traceparent: `00-${CALLER.trace}-${CALLER.span}-00`,
          baggage: BAGGAGE,
        },
        {
          traceparent: `00-${CALLER.trace}-${CALLER.span}-01`,
          baggage: BAGGAGE,
        },
      );

      expect(signedIn.first).toBeDefined();
      expect(signedIn.back).toBeDefined();
      for (const span of [signedIn.first, signedIn.back]) {
        expect(span?.traceId).not.toBe(CALLER.trace);
        expect(span?.parentSpanId ?? "").toBe("");
      }
      expect(signedIn.spans).toContainEqual(
        expect.objectContaining({
          scope: "@opentelemetry/instrumentation-undici",
          traceId: signedIn.back?.traceId,
        }),
      );
      expect(signedIn.redeeming).toHaveLength(1);
      expect(Object.keys(signedIn.redeeming[0] ?? {})).not.toContain(
        "traceparent",
      );
      expect(Object.keys(signedIn.redeeming[0] ?? {})).not.toContain("baggage");
    },
  );

  test("goes on with the trace of a caller and passes it on as OTEL_PROPAGATORS says", async () => {
    const said = {
      traceparent: `00-${CALLER.trace}-${CALLER.span}-01`,
      baggage: BAGGAGE,
    };

    const signedIn = await signIn(
      { OTEL_PROPAGATORS: "tracecontext,baggage" },
      said,
      said,
    );

    expect(signedIn.back).toMatchObject({
      traceId: CALLER.trace,
      parentSpanId: CALLER.span,
    });
    expect(signedIn.redeeming).toMatchObject([
      {
        traceparent: expect.stringContaining(CALLER.trace),
        baggage: BAGGAGE,
      },
    ]);
  });
});
