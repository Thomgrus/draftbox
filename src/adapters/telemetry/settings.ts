import { basename } from "node:path";

// What OpenTelemetry reads to send what it records, and whether it may.
type Environment = {
  readonly OTEL_EXPORTER_OTLP_ENDPOINT?: string | undefined;
  readonly OTEL_EXPORTER_OTLP_TRACES_ENDPOINT?: string | undefined;
  readonly OTEL_EXPORTER_OTLP_METRICS_ENDPOINT?: string | undefined;
  readonly OTEL_SDK_DISABLED?: string | undefined;
};

// OpenTelemetry takes a value of blanks for no value, and true in any case.
const given = (value: string | undefined) => value?.trim() || undefined;

// Whether the process sends what it records, and the name of the service it
// gives by default: the command at entry is the sweep or the application.
// Nothing is sent unless told where, nor when OpenTelemetry is disabled.
// OTEL_SERVICE_NAME, which OpenTelemetry reads itself, comes over the name.
export function telemetrySettings(
  env: Environment,
  entry: string | undefined,
): { readonly serviceName: string } | undefined {
  const endpoint =
    given(env.OTEL_EXPORTER_OTLP_ENDPOINT) ??
    given(env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) ??
    given(env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT);
  const disabled = given(env.OTEL_SDK_DISABLED)?.toLowerCase() === "true";
  if (endpoint === undefined || disabled) return undefined;
  const sweep = entry !== undefined && basename(entry, ".js") === "sweep";
  return { serviceName: sweep ? "draftbox-sweep" : "draftbox" };
}
