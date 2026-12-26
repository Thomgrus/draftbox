// Has the bucket that the environment names let the pages at
// DRAFTBOX_ORIGIN, and no other, send contents to its upload targets from
// a browser: once per bucket, and again when the origin changes. The
// environment is the one the application starts with.
import { allowUploadsFrom } from "../src/adapters/s3/browser-uploads.ts";
import { parseConfig } from "../src/composition/config.ts";

// How long the storage has to answer, in milliseconds.
const PATIENCE = 10_000;

const config = parseConfig(process.env);
if (!config.ok) throw new Error(config.error);
await allowUploadsFrom(config.value.origin, config.value.storage, PATIENCE);
