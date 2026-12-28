// What an agent runs to publish a folder: it hands what the process was
// given to command.ts, which decides everything, and ends as it says.
import "./oldest-node.ts";
import { setTimeout } from "node:timers/promises";
import { command } from "./command.ts";
import { TICKET_VARIABLE } from "./contract.ts";

const stopping = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => stopping.abort());
}
const { status, said } = await command({
  args: process.argv.slice(2),
  ticket: process.env[TICKET_VARIABLE],
  fetch,
  signal: stopping.signal,
  wait: (milliseconds, signal) =>
    setTimeout(milliseconds, undefined, signal === null ? {} : { signal }),
  stopwatch: { elapsed: () => performance.now() },
});
process.exitCode = status;
(status === 0 ? console.log : console.error)(said.join("\n"));
