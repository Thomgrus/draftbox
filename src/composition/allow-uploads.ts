import { openLogger } from "../adapters/log/logger.ts";
import { DEFAULT_LOG_LEVEL, parseLogLevel } from "../adapters/log/settings.ts";
import { exit } from "../adapters/node/exit.ts";
import { allowUploadsFrom } from "../adapters/s3/browser-uploads.ts";
import { parseUploadsConfig } from "./config.ts";

// Has the bucket let the pages at DRAFTBOX_ORIGIN, and no other, send the
// files of a version from a browser, as a command of its own: an
// installation runs it once per bucket, and again when its origin
// changes. The application never does it by itself, which starts without
// a word to the storage. It does its work once and ends, with a status
// that tells whether it failed.
const level = parseLogLevel(process.env);
const log = openLogger(level.ok ? level.value : DEFAULT_LOG_LEVEL);

// How long the storage has to answer, in milliseconds.
const PATIENCE = 10_000;

// What is thrown and caught nowhere ends the process, as it would without
// this, but written as a record and not on standard error. Node raises a
// rejection that nothing handles as such an exception.
process.on("uncaughtException", (error) => {
  log.fatal({ err: error }, "draftbox fails");
  void exit(1);
});

function fail(error: unknown): void {
  log.fatal({ err: error }, "draftbox cannot let its pages send files");
  process.exitCode = 1;
}

const config = parseUploadsConfig(process.env);
if (!level.ok) {
  fail(level.error);
} else if (!config.ok) {
  fail(config.error);
} else {
  const { origin, storage } = config.value;
  try {
    await allowUploadsFrom(origin, storage, PATIENCE);
    log.info(
      { origin, bucket: storage.bucket },
      "draftbox lets its pages send files",
    );
  } catch (error) {
    fail(error);
  }
}
