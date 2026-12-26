import { telemetrySettings } from "../adapters/telemetry/settings.ts";

// Loaded before the application or the sweep, with node --import, so that
// its hooks are in place before they import what is instrumented. Loads
// nothing more unless telemetry is to be sent.
const settings = telemetrySettings(process.env, process.argv[1]);

if (settings !== undefined) {
  const { diag } = await import("@opentelemetry/api");
  const { getStringFromEnv } = await import("@opentelemetry/core");
  const { defaultResource, resourceFromAttributes } = await import(
    "@opentelemetry/resources"
  );
  const { startNodeSdk } = await import("@opentelemetry/sdk-node");
  const { register } = await import("import-in-the-middle/register-hooks.mjs");
  const { instrumentations } = await import(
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
    // Under what OTEL_SERVICE_NAME and OTEL_RESOURCE_ATTRIBUTES tell.
    baseResource: defaultResource().merge(
      resourceFromAttributes({ "service.name": settings.serviceName }),
    ),
  });
  // Once the process has nothing left to do: the application once it has
  // stopped, the sweep once it has swept. Not when it calls process.exit.
  process.once("beforeExit", () => {
    sdk.shutdown().catch((error: unknown) => {
      diag.error("OpenTelemetry did not shut down", error);
    });
  });
}
