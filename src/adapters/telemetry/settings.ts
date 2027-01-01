import { basename } from "node:path";
import type { Result } from "../../domain/result.ts";

// What OpenTelemetry reads to send what it records, and whether it may.
type Environment = {
  readonly OTEL_EXPORTER_OTLP_ENDPOINT?: string | undefined;
  readonly OTEL_SDK_DISABLED?: string | undefined;
  readonly OTEL_CONFIG_FILE?: string | undefined;
};

export type TelemetrySettings = {
  // What the service is called unless OTEL_SERVICE_NAME, which
  // OpenTelemetry reads itself, says otherwise.
  readonly serviceName: string;
};

// The commands that go by a service of their own, the application by
// draftbox.
const SERVICES = new Map<string | undefined, string>([
  ["sweep", "draftbox-sweep"],
  ["capture", "draftbox-capture"],
  ["migrate", "draftbox-migrate"],
]);

// OpenTelemetry takes a value of blanks for no value, and true in any case.
const given = (value: string | undefined) => value?.trim() || undefined;

// Whether the process sends what it records, and how: the command at entry
// is the sweep, the pictures, the migrations or the application. Nothing is
// sent unless OTEL_EXPORTER_OTLP_ENDPOINT says where, which the endpoint of
// each signal only refines, nor when OpenTelemetry is disabled. A file of
// OpenTelemetry would replace every setting read here, and is refused.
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
  const command = entry === undefined ? undefined : basename(entry, ".js");
  return {
    ok: true,
    value: { serviceName: SERVICES.get(command) ?? "draftbox" },
  };
}
