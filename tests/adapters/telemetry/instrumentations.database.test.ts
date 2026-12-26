import { once } from "node:events";
import type * as Http from "node:http";
import { createRequire } from "node:module";
import { inspect } from "node:util";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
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
import { instrumentations } from "../../../src/adapters/telemetry/instrumentations.ts";
import { freePort } from "../../run-resources.ts";

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});
const instrumented = instrumentations();
for (const each of instrumented) each.setTracerProvider(provider);
// Required once instrumented, as an installation imports them once its
// preload has instrumented them.
const require = createRequire(import.meta.url);
const http: typeof Http = require("node:http");
const pg: typeof Pg = require("pg");

afterAll(async () => {
  for (const each of instrumented) each.disable();
  await provider.shutdown();
});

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

describe("the instrumentation of the requests the application answers", () => {
  async function serve() {
    const server = http.createServer((_, response) => response.end());
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    onTestFinished(() => void server.close());
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error();
    return address.port;
  }

  test("spells as REDACTED the parameters that hold a secret, and records no header", async () => {
    const port = await serve();
    const secrets = [
      "sig",
      "Signature",
      "AWSAccessKeyId",
      "X-Goog-Signature",
      "X-Amz-Signature",
      "X-Amz-Credential",
      "X-Amz-Security-Token",
      "code",
      "state",
      "ticket",
    ];
    const query = new URLSearchParams([
      ...secrets.map((name) => [name, `secret-of-${name}`]),
      ["return", "/spaces"],
    ]);

    await fetch(`http://127.0.0.1:${port}/sign-in/callback?${query}`, {
      headers: {
        cookie: "__Host-session=secret-of-the-cookie",
        authorization: "Bearer secret-of-the-authorization",
      },
    });

    const served = spans().filter((span) => span.kind === SpanKind.SERVER);
    expect(served).toHaveLength(1);
    expect(served[0]?.attributes).toMatchObject({
      "url.path": "/sign-in/callback",
      "url.query": [
        ...secrets.map((name) => `${name}=REDACTED`),
        "return=%2Fspaces",
      ].join("&"),
    });
    expect(whole(served)).not.toContain("secret-of-");
  });
});

describe("the instrumentation of fetch", () => {
  test("spells as REDACTED the signature of a signed address, and records no header", async () => {
    const port = await freePort();
    const signed = new URLSearchParams({
      "X-Amz-Credential": "secret-of-the-credential",
      "X-Amz-Signature": "secret-of-the-signature",
      "X-Amz-Security-Token": "secret-of-the-token",
      "X-Amz-Expires": "600",
    });

    await fetch(`http://127.0.0.1:${port}/bucket/key?${signed}`, {
      headers: { authorization: "AWS4-HMAC-SHA256 secret-of-the-header" },
    }).catch(() => {});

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
  });
});
