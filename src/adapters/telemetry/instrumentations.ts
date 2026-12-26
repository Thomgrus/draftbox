import type { Span } from "@opentelemetry/api";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";

// The parameters of a request to the application whose values a span
// spells as REDACTED: those the instrumentation hides by default, which
// this list replaces, then the code and the state that the identity
// provider sends back, and the ticket of a pass.
const SECRET_PARAMETERS = [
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

// pg spells values of a query in the message of some failures, and the
// instrumentation copies that message into the status of the span: the
// status keeps its code alone. The exception it records names the code.
function withoutStatusMessage(span: Span): void {
  const setStatus = span.setStatus.bind(span);
  span.setStatus = ({ code }) => setStatus({ code });
}

// What is traced and measured: the requests the application answers, its
// queries to Postgres, and what it asks with fetch, of the storage and of
// the identity provider. None records a header, a value given to Postgres
// or a secret in an address.
export function instrumentations() {
  return [
    new HttpInstrumentation({ redactedQueryParamsServer: SECRET_PARAMETERS }),
    new PgInstrumentation({
      enhancedDatabaseReporting: false,
      requestHook: withoutStatusMessage,
      connectionHook: withoutStatusMessage,
    }),
    new UndiciInstrumentation(),
  ];
}
