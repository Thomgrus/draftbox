import { describe, expect, test } from "vitest";
import { telemetrySettings } from "../../../src/adapters/telemetry/settings.ts";

const APPLICATION = "/srv/draftbox/dist/composition/main.js";
const SWEEP = "/srv/draftbox/dist/composition/sweep.js";
const ENDPOINT = "http://collector.example:4318";

describe("telemetry", () => {
  test.each([
    "OTEL_EXPORTER_OTLP_ENDPOINT",
    "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
    "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT",
  ])("is sent once %s says where", (name) => {
    expect(telemetrySettings({ [name]: ENDPOINT }, APPLICATION)).toEqual({
      serviceName: "draftbox",
    });
  });

  test.each([
    ["nothing says where", {}],
    ["an endpoint is blank", { OTEL_EXPORTER_OTLP_ENDPOINT: "  " }],
    [
      "OpenTelemetry is disabled",
      { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT, OTEL_SDK_DISABLED: " TRUE " },
    ],
  ])("is not sent when %s", (_, env) => {
    expect(telemetrySettings(env, APPLICATION)).toBeUndefined();
  });

  test.each(["false", "", "1"])(
    "is sent when OTEL_SDK_DISABLED is %o",
    (disabled) => {
      expect(
        telemetrySettings(
          {
            OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT,
            OTEL_SDK_DISABLED: disabled,
          },
          APPLICATION,
        ),
      ).toEqual({ serviceName: "draftbox" });
    },
  );

  test.each([
    [SWEEP, "draftbox-sweep"],
    [APPLICATION, "draftbox"],
    ["/srv/draftbox/dist/composition/sweeper.js", "draftbox"],
    [undefined, "draftbox"],
  ])("from %s is the service %s", (entry, serviceName) => {
    expect(
      telemetrySettings({ OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT }, entry),
    ).toEqual({ serviceName });
  });
});
