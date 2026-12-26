import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";

// Loaded before the application or the sweep, with node --import, so that
// its hooks are in place before they import what is instrumented. Loads
// nothing more unless telemetry is to be sent. Settings it refuses, the
// application and the sweep refuse to start with, and tell why.
const parsed = parseTelemetrySettings(process.env, process.argv[1]);
const settings = parsed.ok ? parsed.value : undefined;

if (settings !== undefined) {
  const { diag } = await import("@opentelemetry/api");
  const { getStringFromEnv, getStringListFromEnv } = await import(
    "@opentelemetry/core"
  );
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

  const instrumented = instrumentations();
  // In the thread of the application, and only the modules instrumented.
  register({
    include: instrumented.flatMap((each) =>
      each.getModuleDefinitions().map(({ name }) => name),
    ),
  });
  const sdk = startNodeSdk({
    // Its own console writes what is less severe than a warning on standard
    // output, which holds JSON lines alone.
    logLevel: getStringFromEnv("OTEL_LOG_LEVEL") ?? "warn",
    instrumentations: instrumented,
    // None but those OTEL_PROPAGATORS names, read as OpenTelemetry reads
    // it: whoever sends a request could otherwise choose its trace, have it
    // go untraced, and have what it likes passed on.
    ...(getStringListFromEnv("OTEL_PROPAGATORS")?.length
      ? {}
      : { propagators: [] }),
    // Nothing writes records of OpenTelemetry yet.
    logRecordProcessors: [],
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
  // Once the process has nothing left to do: the application once it has
  // stopped, the sweep once it has swept. Not when it calls process.exit.
  process.once("beforeExit", () => {
    sdk.shutdown().catch((error: unknown) => {
      diag.error("OpenTelemetry did not shut down", error);
    });
  });
}
