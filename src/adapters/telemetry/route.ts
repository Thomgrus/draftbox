import { context } from "@opentelemetry/api";
import { getRPCMetadata, RPCType } from "@opentelemetry/core";

// Names the route of the request under way, which the instrumentation of
// HTTP then names its span by, and records on it and on its metrics, once
// the answer is sent. Does nothing outside a request it traces.
export function nameRoute(route: string): void {
  const metadata = getRPCMetadata(context.active());
  if (metadata?.type === RPCType.HTTP) metadata.route = route;
}
