import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { end, exit } from "../adapters/node/exit.ts";
import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";
import { sweepOnce } from "./assembly.ts";
import { parseSweepConfig } from "./config.ts";

// The sweep as a command of its own, for whatever runs things on a
// schedule: it does its work once and ends, with a status that tells
// whether it failed.
const level = parseLogLevel(process.env);
const log = openLogger(level.ok ? level.value : DEFAULT_LOG_LEVEL);

// What is thrown and caught nowhere ends the process, as it would without
// this, but written as a record and not on standard error. Node raises a
// rejection that nothing handles as such an exception.
process.on("uncaughtException", (error) => {
  log.fatal({ err: error }, "draftbox fails");
  void exit(1);
});

function fail(error: unknown): void {
  log.fatal({ err: error }, "draftbox cannot sweep");
  process.exitCode = 1;
}

const config = parseSweepConfig(process.env);
const telemetry = parseTelemetrySettings(process.env, process.argv[1]);
if (!level.ok) {
  fail(level.error);
} else if (!config.ok) {
  fail(config.error);
} else if (!telemetry.ok) {
  fail(telemetry.error);
} else {
  try {
    const swept = await sweepOnce(config.value, (error) =>
      log.error({ err: error }, "draftbox reports an error"),
    );
    const { failures, ...removed } = swept;
    log.info(removed, "draftbox swept");
    // The rest was swept all the same: only the status tells that this
    // was not.
    for (const failure of failures) {
      log.error({ err: failure }, "draftbox could not remove files");
      process.exitCode = 1;
    }
  } catch (error) {
    fail(error);
  }
}
await end();
