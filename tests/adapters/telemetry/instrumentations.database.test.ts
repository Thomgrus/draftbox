import { once } from "node:events";
import type * as Http from "node:http";
import { createRequire } from "node:module";
import { inspect } from "node:util";
import { context, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import type * as Pg from "pg";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
} from "vitest";
import {
  instrumentations,
  views,
} from "../../../src/adapters/telemetry/instrumentations.ts";
import { nameRoute } from "../../../src/adapters/telemetry/route.ts";
import { freePort } from "../../run-resources.ts";

// As the SDK keeps it, for a request to have its own context.
const contexts = new AsyncLocalStorageContextManager().enable();
context.setGlobalContextManager(contexts);
const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});
// Gives what was measured when asked.
class Reader extends MetricReader {
  protected override async onForceFlush() {}
  protected override async onShutdown() {}
}
const reader = new Reader();
const meters = new MeterProvider({ readers: [reader], views: views() });
const { instrumented } = instrumentations();
for (const each of instrumented) {
  each.setTracerProvider(provider);
  each.setMeterProvider(meters);
}
// Required once instrumented, as an installation imports them once its
// preload has instrumented them.
const require = createRequire(import.meta.url);
const http: typeof Http = require("node:http");
const pg: typeof Pg = require("pg");

afterAll(async () => {
  for (const each of instrumented) each.disable();
  await provider.shutdown();
  await meters.shutdown();
  context.disable();
});

// The attributes of each point of each metric measured so far.
async function measured() {
  const { resourceMetrics } = await reader.collect();
  return resourceMetrics.scopeMetrics.flatMap(({ metrics }) =>
    metrics.flatMap(({ descriptor, dataPoints }) =>
      dataPoints.map(({ attributes }) => ({
        name: descriptor.name,
        attributes,
      })),
    ),
  );
}

beforeEach(() => exporter.reset());

// What the spans that ended hold, as a person could read it.
function spans() {
  return exporter.getFinishedSpans().map((span) => ({
    scope: span.instrumentationScope.name,
    name: span.name,
    kind: span.kind,
    attributes: span.attributes,
    status: span.status,
    events: span.events,
  }));
}

const whole = (thrown: unknown) =>
  inspect(thrown, { depth: Infinity, showHidden: true });

// The attributes of the spans that hold a header, as their names tell.
const headers = () =>
  spans().flatMap(({ attributes }) =>
    Object.keys(attributes).filter((key) =>
      /^http\.(request|response)\.header\./.test(key),
    ),
  );

const EMAIL = "someone@example.com";

describe("the instrumentation of Postgres", () => {
  test("records a query and its failure, and none of its values", async () => {
    const pool = new pg.Pool({ connectionString: inject("databaseUrl") });
    onTestFinished(() => pool.end());

    const error = await pool
      .query("select $1::integer", [EMAIL])
      .catch((e: unknown) => e);

    expect(whole(error)).toContain(EMAIL);
    expect(spans()).toContainEqual(
      expect.objectContaining({
        scope: "@opentelemetry/instrumentation-pg",
        kind: SpanKind.CLIENT,
        attributes: expect.objectContaining({
          "db.query.text": "select $1::integer",
        }),
        status: { code: SpanStatusCode.ERROR },
      }),
    );
    expect(whole(spans())).not.toContain(EMAIL);
  });

  test("records a connection that fails with its code alone", async () => {
    const port = await freePort();
    const pool = new pg.Pool({
      connectionString: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    });
    onTestFinished(() => pool.end());

    await pool.connect().catch(() => {});

    const connections = spans().filter((span) => span.name.endsWith("connect"));
    expect(connections.map((span) => span.name).sort()).toEqual([
      "pg-pool.connect",
      "pg.connect",
    ]);
    for (const span of connections) {
      expect(span.status).toEqual({ code: SpanStatusCode.ERROR });
    }
  });
});

// The port of a server that answers every request with nothing, by the
// route /*, and fails a request for /fails.
async function serve() {
  const server = http.createServer((request, response) => {
    nameRoute("/*");
    response.statusCode = request.url === "/fails" ? 500 : 200;
    response.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error();
  return address.port;
}

describe("the instrumentation of the requests the application answers", () => {
  test("records neither the path nor the query of a request, nor a list of headers", async () => {
    const port = await serve();
    const query = new URLSearchParams({
      email: EMAIL,
      code: "secret-of-the-code",
      ticket: "secret-of-the-ticket",
    });

    await fetch(`http://127.0.0.1:${port}/visitor-path/callback?${query}`, {
      headers: {
        cookie: "__Host-session=secret-of-the-cookie",
        authorization: "Bearer secret-of-the-authorization",
      },
    });

    const served = spans().filter((span) => span.kind === SpanKind.SERVER);
    expect(served).toHaveLength(1);
    expect(served[0]?.attributes).not.toHaveProperty("url.path");
    expect(served[0]?.attributes).not.toHaveProperty("url.query");
    for (const value of [
      "visitor-path",
      "secret-of-",
      EMAIL,
      "someone%40example.com",
    ]) {
      expect(whole(served)).not.toContain(value);
    }
    expect(headers()).toEqual([]);
  });
});

describe("the route of a request", () => {
  test("names its span and its metrics, in place of its path", async () => {
    const server = http.createServer((_, response) => {
      nameRoute("/people/:email");
      response.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(() => void server.close());
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error();

    await fetch(`http://127.0.0.1:${address.port}/people/${EMAIL}`);

    const served = spans().filter((span) => span.kind === SpanKind.SERVER);
    expect(served).toMatchObject([
      {
        name: "GET /people/:email",
        attributes: { "http.route": "/people/:email" },
      },
    ]);
    expect(served[0]?.attributes).not.toHaveProperty("url.path");
    expect(whole(served)).not.toContain(EMAIL);
    expect(await measured()).toContainEqual({
      name: "http.server.request.duration",
      attributes: expect.objectContaining({ "http.route": "/people/:email" }),
    });
  });

  test("is named in vain outside a request", () => {
    expect(() => nameRoute("/people/:email")).not.toThrow();
    expect(spans()).toEqual([]);
  });
});

describe("who sends a request", () => {
  // Who sent a request, as a proxy forwards it or as the browser tells, and
  // the host it names.
  const VISITOR = {
    forwarded: "for=198.51.100.9;host=visitor-host.example;proto=https",
    proxied: "203.0.113.7",
    host: "other-visitor-host.example",
    agent: "Mozilla/5.0 (visitor-of-the-application)",
  };

  test("is recorded nowhere", async () => {
    const port = await serve();

    await fetch(`http://127.0.0.1:${port}/`, {
      headers: { forwarded: VISITOR.forwarded, "user-agent": VISITOR.agent },
    });
    await fetch(`http://127.0.0.1:${port}/`, {
      headers: {
        "x-forwarded-for": VISITOR.proxied,
        "x-forwarded-host": VISITOR.host,
      },
    });

    const served = spans().filter((span) => span.kind === SpanKind.SERVER);
    expect(served).toHaveLength(2);
    for (const value of [
      "198.51.100.9",
      "visitor-host.example",
      VISITOR.proxied,
      VISITOR.host,
      VISITOR.agent,
    ]) {
      expect(whole(served)).not.toContain(value);
      expect(whole(await measured())).not.toContain(value);
    }
    for (const span of served) {
      expect(Object.keys(span.attributes)).not.toEqual(
        expect.arrayContaining([
          expect.stringMatching(/^(client|network\.peer|user_agent|server)\./),
        ]),
      );
    }
  });
});

describe("the metrics", () => {
  test("keep what was asked, of which server and how it went, and nothing else", async () => {
    const port = await serve();
    const pool = new pg.Pool({ connectionString: inject("databaseUrl") });
    onTestFinished(() => pool.end());

    await fetch(`http://127.0.0.1:${port}/`);
    await fetch(`http://127.0.0.1:${port}/fails`);
    await pool.query("select 1");
    await pool.query("select $1::integer", [EMAIL]).catch(() => {});
    meters
      .getMeter("elsewhere")
      .createCounter("visits")
      .add(1, { "client.address": "203.0.113.7", "url.scheme": "https" });

    const points = await measured();
    const kept = new Set(
      points.flatMap((each) => Object.keys(each.attributes)),
    );
    expect([...kept].sort()).toEqual([
      "db.client.connection.state",
      "db.namespace",
      "db.operation.name",
      "db.system.name",
      "error.type",
      "http.request.method",
      "http.response.status_code",
      "http.route",
      "network.protocol.version",
      "server.address",
      "server.port",
      "url.scheme",
    ]);
    expect(points).toContainEqual({
      name: "visits",
      attributes: { "url.scheme": "https" },
    });
  });
});

describe("the instrumentation of fetch", () => {
  test("records whole the address of a document, as one that describes an agent is told by nothing else", async () => {
    const port = await serve();
    const address = `http://127.0.0.1:${port}/agents/client.json?version=2`;

    await fetch(address);

    expect(spans()).toContainEqual(
      expect.objectContaining({
        kind: SpanKind.CLIENT,
        attributes: expect.objectContaining({ "url.full": address }),
      }),
    );
  });

  test("spells as REDACTED the signature of a signed address, and records no list of headers", async () => {
    const port = await serve();
    const signed = new URLSearchParams({
      "X-Amz-Credential": "secret-of-the-credential",
      "X-Amz-Signature": "secret-of-the-signature",
      "X-Amz-Security-Token": "secret-of-the-token",
      "X-Amz-Expires": "600",
    });

    await fetch(`http://127.0.0.1:${port}/bucket/key?${signed}`, {
      headers: { authorization: "AWS4-HMAC-SHA256 secret-of-the-header" },
    });

    expect(spans()).toContainEqual(
      expect.objectContaining({
        scope: "@opentelemetry/instrumentation-undici",
        kind: SpanKind.CLIENT,
        attributes: expect.objectContaining({
          "url.full": `http://127.0.0.1:${port}/bucket/key?X-Amz-Credential=REDACTED&X-Amz-Signature=REDACTED&X-Amz-Security-Token=REDACTED&X-Amz-Expires=600`,
        }),
      }),
    );
    expect(whole(spans())).not.toContain("secret-of-");
    expect(headers()).toEqual([]);
  });
});
