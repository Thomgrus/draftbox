// Runs the whole application on this machine, for a browser of this
// machine, until it is told to stop.
//
// A terminal that interrupts tells every process it started, all at once,
// and what runs a task may tell again. So everything else runs apart from
// the terminal, in dev/stack.ts, and is told once from here: the
// application then finishes what it is doing before what it runs on
// stops. Told a second time, everything ends at once.
import { spawn } from "node:child_process";
import { once } from "node:events";

const stack = spawn(process.execPath, ["dev/stack.ts"], {
  stdio: "inherit",
  detached: true,
});
const exited = once(stack, "exit");

// How long after the first one a signal counts as a second, in
// milliseconds: longer than what runs a task takes to tell again.
const AGAIN = 1_000;
let toldAt: number | undefined;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    const { pid } = stack;
    if (pid === undefined) return;
    if (toldAt === undefined) {
      toldAt = Date.now();
      stack.kill("SIGTERM");
    } else if (Date.now() - toldAt > AGAIN) {
      // The whole group that the stack leads.
      process.kill(-pid, "SIGKILL");
    }
  });
}

const [code] = await exited;
process.exitCode = code === 0 ? 0 : 1;
