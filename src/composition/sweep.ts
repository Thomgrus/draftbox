import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { sweepOnce } from "./assembly.ts";
import { parseSweepConfig } from "./config.ts";

// The sweep as a command of its own, for whatever runs things on a
// schedule: it does its work once and ends, with a status that tells
// whether it failed.
const level = parseLogLevel(process.env);
const log = openLogger(level.ok ? level.value : DEFAULT_LOG_LEVEL);

function fail(error: unknown): void {
  log.fatal({ err: error }, "draftbox cannot sweep");
  process.exitCode = 1;
}

const config = parseSweepConfig(process.env);
if (!level.ok) {
  fail(level.error);
} else if (!config.ok) {
  fail(config.error);
} else {
  try {
    const swept = await sweepOnce(config.value, (error) =>
      log.error({ err: error }, "draftbox reports an error"),
    );
    log.info({ prototypes: swept.prototypes }, "draftbox swept");
  } catch (error) {
    fail(error);
  }
}
