import { describe, expect, test } from "vitest";
import { parseTelemetrySettings } from "../../../src/adapters/telemetry/settings.ts";

const APPLICATION = "/srv/draftbox/dist/composition/main.js";
const SWEEP = "/srv/draftbox/dist/composition/sweep.js";
const ENDPOINT = "http://collector.example:4318";
const SENT = { OTEL_EXPORTER_OTLP_ENDPOINT: ENDPOINT };

describe("telemetry", () => {
  test("is sent once OTEL_EXPORTER_OTLP_ENDPOINT says where", () => {
    expect(parseTelemetrySettings(SENT, APPLICATION)).toEqual({
      ok: true,
      value: { serviceName: "draftbox", propagation: false },
    });
  });

  test.each<[string, Record<string, string>]>([
    ["nothing says where", {}],
    ["the endpoint is blank", { OTEL_EXPORTER_OTLP_ENDPOINT: "  " }],
    [
      "only the endpoint of traces says where",
      { OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: ENDPOINT },
    ],
    [
      "only the endpoint of metrics says where",
      { OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: ENDPOINT },
    ],
    ["OpenTelemetry is disabled", { ...SENT, OTEL_SDK_DISABLED: " TRUE " }],
  ])("is not sent when %s", (_, env) => {
    expect(parseTelemetrySettings(env, APPLICATION)).toEqual({
      ok: true,
      value: undefined,
    });
  });

  test.each(["false", "", "1"])(
    "is sent when OTEL_SDK_DISABLED is %o",
    (disabled) => {
      expect(
        parseTelemetrySettings(
          { ...SENT, OTEL_SDK_DISABLED: disabled },
          APPLICATION,
        ),
      ).toMatchObject({ ok: true, value: { serviceName: "draftbox" } });
    },
  );

  test.each([
    [SWEEP, "draftbox-sweep"],
    [APPLICATION, "draftbox"],
    ["/srv/draftbox/dist/composition/sweeper.js", "draftbox"],
    [undefined, "draftbox"],
  ])("from %s is the service %s", (entry, serviceName) => {
    expect(parseTelemetrySettings(SENT, entry)).toMatchObject({
      ok: true,
      value: { serviceName },
    });
  });

  test.each([
    [undefined, false],
    [" ", false],
    ["none", true],
    ["tracecontext", true],
  ])("with OTEL_PROPAGATORS %o, propagates as it says: %o", (given, said) => {
    expect(
      parseTelemetrySettings({ ...SENT, OTEL_PROPAGATORS: given }, APPLICATION),
    ).toMatchObject({ ok: true, value: { propagation: said } });
  });

  test.each([{}, SENT])("refuses a file of OpenTelemetry, with %o", (env) => {
    expect(
      parseTelemetrySettings(
        { ...env, OTEL_CONFIG_FILE: "/etc/otel.yaml" },
        APPLICATION,
      ),
    ).toEqual({ ok: false, error: "unsupported-otel-config-file" });
  });

  test("takes a blank OTEL_CONFIG_FILE for none", () => {
    expect(
      parseTelemetrySettings({ ...SENT, OTEL_CONFIG_FILE: " " }, APPLICATION),
    ).toMatchObject({ ok: true, value: { serviceName: "draftbox" } });
  });
});
