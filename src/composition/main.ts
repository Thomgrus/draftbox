import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { parseListenSettings } from "../adapters/node/settings.ts";
import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";
import { run } from "./assembly.ts";
import { parseConfig, parseDrain } from "./config.ts";

// How long a request under way has to finish once the process takes no
// more, in milliseconds.
const GRACE = 10_000;

const level = parseLogLevel(process.env);
const log = openLogger(level.ok ? level.value : DEFAULT_LOG_LEVEL);

// What is thrown and caught nowhere ends the process, as it would without
// this, but written as a record and not on standard error. Node raises a
// rejection that nothing handles as such an exception.
process.on("uncaughtException", (error) => {
  log.fatal({ err: error }, "draftbox fails");
  process.exit(1);
});

function report(error: unknown): void {
  log.error({ err: error }, "draftbox reports an error");
}

// Ends the process with what stops it from starting, which .env.example
// tells how to set right.
function refuse(error: unknown): never {
  log.fatal({ err: error }, "draftbox cannot start");
  process.exit(1);
}

if (!level.ok) refuse(level.error);
const config = parseConfig(process.env);
if (!config.ok) refuse(config.error);
const settings = parseListenSettings(process.env);
if (!settings.ok) refuse(settings.error);
const drain = parseDrain(process.env);
if (!drain.ok) refuse(drain.error);
const telemetry = parseTelemetrySettings(process.env, process.argv[1]);
if (!telemetry.ok) refuse(telemetry.error);

// Loaded only when telemetry is sent, as the preload loads OpenTelemetry.
const routed =
  telemetry.value === undefined
    ? undefined
    : (await import("../adapters/telemetry/route.ts")).nameRoute;

const application = await run(config.value, settings.value, {
  drain: drain.value,
  grace: GRACE,
  report,
  routed,
}).catch(refuse);
// Before it says that it answers: a signal that comes first would end the
// process at once. The same signal sent again ends the process at once,
// for a stop that takes too long.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    application.stop().catch((error: unknown) => {
      log.fatal({ err: error }, "draftbox cannot stop");
      process.exit(1);
    });
  });
}
log.info({ origin: config.value.origin }, "draftbox answers");
