import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";

// Loaded before the application or the sweep, with node --import, so that
// its hooks are in place before they import what is instrumented. Loads
// nothing more unless telemetry is to be sent. Settings it refuses, the
// application and the sweep refuse to start with, and tell why.
const parsed = parseTelemetrySettings(process.env, process.argv[1]);
const settings = parsed.ok ? parsed.value : undefined;

if (settings !== undefined) {
  const { DiagLogLevel, diag } = await import("@opentelemetry/api");
  const { diagLogLevelFromString, getStringFromEnv, getStringListFromEnv } =
    await import("@opentelemetry/core");
  const {
    defaultResource,
    resourceFromAttributes,
    serviceInstanceIdDetector,
    serviceNameEnvDetector,
  } = await import("@opentelemetry/resources");
  const { startNodeSdk } = await import("@opentelemetry/sdk-node");
  const { register } = await import("import-in-the-middle/register-hooks.mjs");
  const { instrumentations, views } = await import(
    "../adapters/telemetry/instrumentations.ts"
  );

  const { instrumented, sendLogs } = instrumentations();
  // In the thread of the application, and only the modules instrumented.
  register({
    include: instrumented.flatMap((each) =>
      each.getModuleDefinitions().map(({ name }) => name),
    ),
  });
  // What OpenTelemetry tells of itself, at OTEL_LOG_LEVEL, warnings and
  // what is more severe unless told.
  const diagnosed =
    diagLogLevelFromString(getStringFromEnv("OTEL_LOG_LEVEL")) ??
    DiagLogLevel.WARN;
  const sdk = startNodeSdk({
    // While it starts, its own console tells warnings at most: it writes
    // what is less severe on standard output, which holds JSON lines alone,
    // and the rest on standard error.
    logLevel: DiagLogLevel[Math.min(diagnosed, DiagLogLevel.WARN)],
    instrumentations: instrumented,
    // None but those OTEL_PROPAGATORS names, read as OpenTelemetry reads
    // it: whoever sends a request could otherwise choose its trace, have it
    // go untraced, and have what it likes passed on.
    ...(getStringListFromEnv("OTEL_PROPAGATORS")?.length
      ? {}
      : { propagators: [] }),
    // Under what OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES tell, and of
    // the process its runtime alone: not its user, its command or its host.
    resourceDetectors: [serviceInstanceIdDetector, serviceNameEnvDetector],
    baseResource: defaultResource().merge(
      resourceFromAttributes({
        "service.name": settings.serviceName,
        "process.runtime.name": "nodejs",
        "process.runtime.version": process.versions.node,
      }),
    ),
    views: views(),
  });
  // Then as records of log, of any level that diag lets through, from a
  // logger opened before records are sent: what it tells of records it
  // fails to send is not sent, to fail again.
  const { diagnostics, openLogger } = await import("../adapters/log/logger.ts");
  diag.setLogger(diagnostics(openLogger("trace")), {
    logLevel: diagnosed,
    suppressOverrideMessage: true,
  });
  sendLogs();
  // Once the process has nothing left to do: the application once it has
  // stopped, the sweep once it has swept. Not when it calls process.exit.
  process.once("beforeExit", () => {
    sdk.shutdown().catch((error: unknown) => {
      diag.error("OpenTelemetry did not shut down", error);
    });
  });
}
