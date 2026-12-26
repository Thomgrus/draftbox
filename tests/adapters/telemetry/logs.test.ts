import { createRequire } from "node:module";
import { context, logs, SeverityNumber } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  SimpleLogRecordProcessor,
} from "@opentelemetry/sdk-logs";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import type * as Pino from "pino";
import { afterAll, expect, test } from "vitest";
import { instrumentations } from "../../../src/adapters/telemetry/instrumentations.ts";

// As the SDK keeps it, for a span to be the one records are written in.
const contexts = new AsyncLocalStorageContextManager().enable();
context.setGlobalContextManager(contexts);
const exporter = new InMemoryLogRecordExporter();
const provider = new LoggerProvider({
  processors: [new SimpleLogRecordProcessor({ exporter })],
});
logs.setGlobalLoggerProvider(provider);
const tracer = new TracerProvider().getTracer("test");
const { instrumented, sendLogs } = instrumentations();
// Required once instrumented, as an installation imports it once its
// preload has instrumented it.
const require = createRequire(import.meta.url);
const { pino }: typeof Pino = require("pino");

afterAll(async () => {
  for (const each of instrumented) each.disable();
  await provider.shutdown();
  context.disable();
  logs.disable();
});

test("writes each record with the span it is written in, and sends those of a logger opened once told to", () => {
  const lines: string[] = [];
  const destination = { write: (line: string) => void lines.push(line) };
  const before = pino({}, destination);
  sendLogs();
  const after = pino({}, destination);

  const span = tracer.startActiveSpan("request", (span) => {
    before.warn("written alone");
    after.warn("written and sent");
    span.end();
    return span.spanContext();
  });

  const written = { trace_id: span.traceId, span_id: span.spanId };
  expect(lines.map((line) => JSON.parse(line))).toMatchObject([
    { msg: "written alone", ...written, trace_flags: "01" },
    { msg: "written and sent", ...written, trace_flags: "01" },
  ]);
  expect(
    exporter.getFinishedLogRecords().map((record) => ({
      body: record.body,
      severityNumber: record.severityNumber,
      traceId: record.spanContext?.traceId,
      spanId: record.spanContext?.spanId,
    })),
  ).toEqual([
    {
      body: "written and sent",
      severityNumber: SeverityNumber.WARN,
      traceId: span.traceId,
      spanId: span.spanId,
    },
  ]);
});
