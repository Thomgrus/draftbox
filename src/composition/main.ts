import { listen } from "../adapters/node/server.ts";
import { parseListenSettings } from "../adapters/node/settings.ts";
import { assemble } from "./assembly.ts";
import { parseConfig } from "./config.ts";

// How long a request under way has to finish once the process is told to
// stop, in milliseconds.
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

const application = await assemble(config.value, report).catch(refuse);
const server = await listen(application.answer, settings.value, {
  grace: GRACE,
  report,
}).catch(refuse);
console.log(`draftbox answers at ${config.value.origin}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.stop();
    await application.close();
  });
}
