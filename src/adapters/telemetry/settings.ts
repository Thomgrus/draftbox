import { basename } from "node:path";
import type { Result } from "../../domain/result.ts";

// What OpenTelemetry reads to send what it records, and whether it may.
type Environment = {
  readonly OTEL_EXPORTER_OTLP_ENDPOINT?: string | undefined;
  readonly OTEL_SDK_DISABLED?: string | undefined;
  readonly OTEL_PROPAGATORS?: string | undefined;
  readonly OTEL_CONFIG_FILE?: string | undefined;
};

export type TelemetrySettings = {
  // What the service is called unless OTEL_SERVICE_NAME, which
  // OpenTelemetry reads itself, says otherwise.
  readonly serviceName: string;
  // Whether a trace goes on from a request the application answers, and on
  // to what it asks: only as OTEL_PROPAGATORS tells, which OpenTelemetry
  // reads itself. Whoever sends a request could otherwise choose its trace
  // or have it go untraced, and pass what it likes on.
  readonly propagation: boolean;
};

// OpenTelemetry takes a value of blanks for no value, and true in any case.
const given = (value: string | undefined) => value?.trim() || undefined;

// Whether the process sends what it records, and how: the command at entry
// is the sweep or the application. Nothing is sent unless
// OTEL_EXPORTER_OTLP_ENDPOINT says where, which the endpoint of each signal
// only refines, nor when OpenTelemetry is disabled. A file of OpenTelemetry
// would replace every setting read here, and is refused.
export function parseTelemetrySettings(
  env: Environment,
  entry: string | undefined,
): Result<TelemetrySettings | undefined, "unsupported-otel-config-file"> {
  if (given(env.OTEL_CONFIG_FILE) !== undefined) {
    return { ok: false, error: "unsupported-otel-config-file" };
  }
  const endpoint = given(env.OTEL_EXPORTER_OTLP_ENDPOINT);
  const disabled = given(env.OTEL_SDK_DISABLED)?.toLowerCase() === "true";
  if (endpoint === undefined || disabled) return { ok: true, value: undefined };
  const sweep = entry !== undefined && basename(entry, ".js") === "sweep";
  return {
    ok: true,
    value: {
      serviceName: sweep ? "draftbox-sweep" : "draftbox",
      propagation: given(env.OTEL_PROPAGATORS) !== undefined,
    },
  };
}
