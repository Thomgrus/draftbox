import { once } from "node:events";
import { createServer } from "node:http";
import { onTestFinished } from "vitest";
import { z } from "zod";

// An attribute as OTLP spells it in JSON: its value under the name of its
// type.
const Attributes = z
  .array(
    z.object({ key: z.string(), value: z.record(z.string(), z.unknown()) }),
  )
  .transform((attributes) =>
    Object.fromEntries(
      attributes.map(({ key, value }) => [key, Object.values(value)[0]]),
    ),
  );

const Resource = z.object({ attributes: Attributes });
const Scope = z.object({ name: z.string() });

const Traces = z.object({
  resourceSpans: z.array(
    z.object({
      resource: Resource,
      scopeSpans: z.array(
        z.object({
          scope: Scope,
          spans: z.array(
            z.object({
              traceId: z.string(),
              spanId: z.string(),
              parentSpanId: z.string().optional(),
              name: z.string(),
              kind: z.number(),
              attributes: Attributes,
              status: z.object({}).loose(),
            }),
          ),
        }),
      ),
    }),
  ),
});

const Points = z.object({
  dataPoints: z.array(z.object({ attributes: Attributes })),
});

const Metrics = z.object({
  resourceMetrics: z.array(
    z.object({
      resource: Resource,
      scopeMetrics: z.array(
        z.object({
          scope: Scope,
          metrics: z.array(
            z.object({
              name: z.string(),
              // Under what the metric is.
              histogram: Points.optional(),
              sum: Points.optional(),
              gauge: Points.optional(),
            }),
          ),
        }),
      ),
    }),
  ),
});

const Logs = z.object({
  resourceLogs: z.array(
    z.object({
      resource: Resource,
      scopeLogs: z.array(
        z.object({
          scope: Scope,
          logRecords: z.array(
            z.object({
              severityNumber: z.number(),
              severityText: z.string(),
              body: z.object({ stringValue: z.string() }),
              attributes: Attributes,
              traceId: z.string().optional(),
              spanId: z.string().optional(),
            }),
          ),
        }),
      ),
    }),
  ),
});

// Takes what OpenTelemetry sends over OTLP/HTTP in JSON, until the test
// ends, and answers that it took it.
export async function otlpReceiver() {
  const received: { path: string | undefined; text: string }[] = [];
  const server = createServer((request, response) => {
    let text = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      text += chunk;
    });
    request.on("end", () => {
      received.push({ path: request.url, text });
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error();
  const at = (path: string) =>
    received
      .filter((each) => each.path === path)
      .map((each) => JSON.parse(each.text));
  return {
    endpoint: `http://127.0.0.1:${address.port}`,
    // Everything it was sent, as it was sent.
    text: () => received.map((each) => each.text).join("\n"),
    // Each span, with the service that sent it and the instrumentation
    // that made it.
    spans: () =>
      at("/v1/traces")
        .flatMap((body) => Traces.parse(body).resourceSpans)
        .flatMap(({ resource, scopeSpans }) =>
          scopeSpans.flatMap(({ scope, spans }) =>
            spans.map((span) => ({
              service: resource.attributes["service.name"],
              resource: resource.attributes,
              scope: scope.name,
              ...span,
            })),
          ),
        ),
    // The name of each metric, with the service that sent it.
    metrics: () =>
      at("/v1/metrics")
        .flatMap((body) => Metrics.parse(body).resourceMetrics)
        .flatMap(({ resource, scopeMetrics }) =>
          scopeMetrics.flatMap(({ metrics }) =>
            metrics.map(({ name }) => ({
              service: resource.attributes["service.name"],
              name,
            })),
          ),
        ),
    // The attributes of each point of each metric, with its name.
    points: () =>
      at("/v1/metrics")
        .flatMap((body) => Metrics.parse(body).resourceMetrics)
        .flatMap(({ scopeMetrics }) => scopeMetrics)
        .flatMap(({ metrics }) => metrics)
        .flatMap(({ name, histogram, sum, gauge }) => {
          const points = histogram ?? sum ?? gauge;
          return (points?.dataPoints ?? []).map(({ attributes }) => ({
            name,
            attributes,
          }));
        }),
    // Each record of log, its message as its body, with the service that
    // sent it and the instrumentation that made it.
    logs: () =>
      at("/v1/logs")
        .flatMap((body) => Logs.parse(body).resourceLogs)
        .flatMap(({ resource, scopeLogs }) =>
          scopeLogs.flatMap(({ scope, logRecords }) =>
            logRecords.map(({ body, ...record }) => ({
              service: resource.attributes["service.name"],
              scope: scope.name,
              body: body.stringValue,
              ...record,
            })),
          ),
        ),
  };
}

// What the receiver is told to the application or the sweep: the standard
// variables of OpenTelemetry, which then sends in JSON to be read here.
export const sendingTo = (receiver: { readonly endpoint: string }) => ({
  OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint,
  OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
});

// How long the application or the sweep waits for its telemetry to be sent
// before it ends, in milliseconds, and what a test allows on top of it for
// the rest of its end on a busy machine.
export const PATIENCE = 5_000;
export const MARGIN = 4_000;

// What has OpenTelemetry wait a minute for each sending, retries included,
// unless the process ends first: far longer than a test.
export const UNANSWERED_FOR_A_MINUTE = {
  OTEL_EXPORTER_OTLP_TIMEOUT: "60000",
  OTEL_BSP_EXPORT_TIMEOUT: "60000",
  OTEL_BLRP_EXPORT_TIMEOUT: "60000",
  OTEL_METRIC_EXPORT_TIMEOUT: "60000",
};
