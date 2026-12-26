import { sweepOnce } from "./assembly.ts";
import { parseSweepConfig } from "./config.ts";

// The sweep as a command of its own, for whatever runs things on a
// schedule: it does its work once and ends, with a status that tells
// whether it failed.
const config = parseSweepConfig(process.env);
if (config.ok) {
  try {
    const swept = await sweepOnce(config.value, console.error);
    console.log(`draftbox swept ${swept.prototypes} deleted prototypes`);
  } catch (error) {
    console.error("draftbox cannot sweep:", error);
    process.exitCode = 1;
  }
} else {
  console.error("draftbox cannot sweep:", config.error);
  process.exitCode = 1;
}
