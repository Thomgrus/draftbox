import { parseListenSettings } from "../adapters/node/settings.ts";
import { run } from "./assembly.ts";
import { parseConfig } from "./config.ts";

// How long the process goes on answering once it is told to stop, while it
// says that it cannot serve, in milliseconds. Kubernetes stops routing to
// an instance as it tells it to stop, and that takes seconds to reach every
// machine.
const DRAIN = 5_000;

// How long a request under way has to finish once the process takes no
// more, in milliseconds.
const GRACE = 10_000;

function report(error: unknown): void {
  console.error(error);
}

// Ends the process with what stops it from starting, which .env.example
// tells how to set right.
function refuse(error: unknown): never {
  console.error("draftbox cannot start:", error);
  process.exit(1);
}

const config = parseConfig(process.env);
if (!config.ok) refuse(config.error);
const settings = parseListenSettings(process.env);
if (!settings.ok) refuse(settings.error);

const application = await run(config.value, settings.value, {
  drain: DRAIN,
  grace: GRACE,
  report,
}).catch(refuse);
// Before it says that it answers: a signal that comes first would end the
// process at once. The same signal sent again ends the process at once,
// for a stop that takes too long.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, application.stop);
}
console.log(`draftbox answers at ${config.value.origin}`);
