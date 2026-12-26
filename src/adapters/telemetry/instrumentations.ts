import type { Span } from "@opentelemetry/api";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import {
  createAllowListAttributesProcessor,
  type ViewOptions,
} from "@opentelemetry/sdk-metrics";

// What a request tells of who sent it, or holds as its sender wrote it
// beyond its path and its method: the address it came from, directly or as
// a proxy forwards it, its user agent, the host and port it names, and its
// query, which a form of a prototype fills with what a visitor types. Node
// answers only a method of a list it knows. The instrumentation lets what
// this hook gives override what it reads, and a span keeps no attribute
// that is undefined.
const SENDER = {
  "client.address": undefined,
  "network.peer.address": undefined,
  "network.peer.port": undefined,
  "user_agent.original": undefined,
  "server.address": undefined,
  "server.port": undefined,
  "url.query": undefined,
};

// The attributes a metric keeps, every other dropped: what was asked, of
// which server and how it went, never who asked.
const METRIC_ATTRIBUTES = [
  "http.request.method",
  "http.response.status_code",
  "url.scheme",
  "network.protocol.version",
  "error.type",
  "server.address",
  "server.port",
  "db.system.name",
  "db.namespace",
  "db.operation.name",
  "db.client.connection.state",
];

// How every metric is kept: with the attributes above alone.
export function views(): ViewOptions[] {
  return [
    {
      instrumentName: "*",
      attributesProcessors: [
        createAllowListAttributesProcessor(METRIC_ATTRIBUTES),
      ],
    },
  ];
}

// pg spells values of a query in the message of some failures, and the
// instrumentation copies that message into the status of the span: the
// status keeps its code alone. The exception it records names the code.
function withoutStatusMessage(span: Span): void {
  const setStatus = span.setStatus.bind(span);
  span.setStatus = ({ code }) => setStatus({ code });
}

// What is traced and measured: the requests the application answers, its
// queries to Postgres, and what it asks with fetch, of the storage and of
// the identity provider. None records a cookie, an authorization or any
// other header by name, who sent a request or what it wrote beyond its path
// and its method, a value given to Postgres or a secret in an address.
export function instrumentations() {
  return [
    new HttpInstrumentation({ startIncomingSpanHook: () => SENDER }),
    new PgInstrumentation({
      enhancedDatabaseReporting: false,
      requestHook: withoutStatusMessage,
      connectionHook: withoutStatusMessage,
    }),
    new UndiciInstrumentation(),
  ];
}
