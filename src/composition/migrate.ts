import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { end, exit } from "../adapters/node/exit.ts";
import { migrate } from "../adapters/postgres/migrations.ts";
import { parseDatabaseUrl } from "../adapters/postgres/settings.ts";
import { LIMITS } from "../domain/limits.ts";

// Brings the database that DATABASE_URL names up to date, as a command of
// its own: an installation runs it before a version of the application
// that needs it, which never does it by itself. It does its work once and
// ends, with a status that tells whether it failed.
const level = parseLogLevel(process.env);
const log = openLogger(level.ok ? level.value : DEFAULT_LOG_LEVEL);

// How long the database has to take a connection, in milliseconds.
const PATIENCE = 10_000;

// What is thrown and caught nowhere ends the process, as it would without
// this, but written as a record and not on standard error. Node raises a
// rejection that nothing handles as such an exception.
process.on("uncaughtException", (error) => {
  log.fatal({ err: error }, "draftbox fails");
  void exit(1);
});

function fail(error: unknown): void {
  log.fatal({ err: error }, "draftbox cannot migrate");
  process.exitCode = 1;
}

const { DATABASE_URL } = process.env;
const url = parseDatabaseUrl(DATABASE_URL);
if (!level.ok) {
  fail(level.error);
} else if (!url.ok) {
  fail(url.error);
} else {
  try {
    await migrate(
      url.value,
      {
        patience: PATIENCE,
        wait: LIMITS.migrationWaitTime,
        lock: LIMITS.migrationLockTime,
      },
      (error) => log.error({ err: error }, "draftbox reports an error"),
    );
    log.info("draftbox migrated");
  } catch (error) {
    fail(error);
  }
}
await end();
