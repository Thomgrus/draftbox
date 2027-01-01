import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { end, exit } from "../adapters/node/exit.ts";
import { parseTelemetrySettings } from "../adapters/telemetry/settings.ts";
import { captureOnce } from "./assembly.ts";
import { parseCaptureConfig } from "./config.ts";

// The pictures of the prototypes as a command of its own, for whatever runs
// things on a schedule: it takes those that are missing and ends, with a
// status that tells whether something kept it from it. A prototype that
// gives no picture is no failure: that is told, and that one goes without.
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
  log.fatal({ err: error }, "draftbox cannot take pictures");
  process.exitCode = 1;
}

const config = parseCaptureConfig(process.env);
const telemetry = parseTelemetrySettings(process.env, process.argv[1]);
if (!level.ok) {
  fail(level.error);
} else if (!config.ok) {
  fail(config.error);
} else if (!telemetry.ok) {
  fail(telemetry.error);
} else {
  try {
    const captured = await captureOnce(config.value, (error) =>
      log.error({ err: error }, "draftbox reports an error"),
    );
    if (captured === undefined) {
      log.info("draftbox takes pictures already");
    } else {
      const { taken, failed, left, failures } = captured;
      for (const each of failed) {
        log.warn(each, "draftbox could not picture a version");
      }
      log.info(
        { taken, failed: failed.length, left },
        "draftbox took pictures",
      );
      for (const failure of failures) {
        log.error({ err: failure }, "draftbox was kept from taking pictures");
        process.exitCode = 1;
      }
    }
  } catch (error) {
    fail(error);
  }
}
await end();
