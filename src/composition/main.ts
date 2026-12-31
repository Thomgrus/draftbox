import { openLogger } from "../adapters/log/logger.ts";
import { securityJournal } from "../adapters/log/security-journal.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { end, exit } from "../adapters/node/exit.ts";
import { parseListenSettings } from "../adapters/node/settings.ts";
import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";
import type { Result } from "../domain/result.ts";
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
  void exit(1);
});

function report(error: unknown): void {
  log.error({ err: error }, "draftbox reports an error");
}

// Written whatever the level of the rest: an installation that is to be
// quiet still tells who was refused.
const journal = securityJournal(openLogger("info"));

// Ends the process with what stops it from starting, which .env.example
// tells how to set right.
function refuse(error: unknown): Promise<never> {
  log.fatal({ err: error }, "draftbox cannot start");
  return exit(1);
}

// What a setting holds, unless it stops the process from starting.
async function accepted<T>(setting: Result<T, string>): Promise<T> {
  return setting.ok ? setting.value : refuse(setting.error);
}

await accepted(level);
const config = await accepted(parseConfig(process.env));
const settings = await accepted(parseListenSettings(process.env));
const drain = await accepted(parseDrain(process.env));
const telemetry = await accepted(
  parseTelemetrySettings(process.env, process.argv[1]),
);

// Loaded only when telemetry is sent, as the preload loads OpenTelemetry.
const routed =
  telemetry === undefined
    ? undefined
    : (await import("../adapters/telemetry/route.ts")).nameRoute;

const application = await run(config, settings, {
  drain,
  grace: GRACE,
  report,
  journal,
  routed,
}).catch(refuse);
// Before it says that it answers: a signal that comes first would end the
// process at once. The same signal sent again ends the process at once,
// for a stop that takes too long.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    application.stop().then(end, (error: unknown) => {
      log.fatal({ err: error }, "draftbox cannot stop");
      return exit(1);
    });
  });
}
log.info({ origin: config.origin }, "draftbox answers");
