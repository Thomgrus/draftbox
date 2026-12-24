// Runs the whole application on this machine, for a browser of this
// machine, until it is told to stop.
//
// A terminal that interrupts tells every process it started, all at once,
// and what runs a task may tell again. So everything else runs apart from
// the terminal, in dev/stack.ts, and is told once from here: the
// application then finishes what it is doing before what it runs on
// stops. Told a second time, everything ends at once.
//
// The stack also stops when this process is gone, however it went: it
// holds the other end of a pipe that closes then. With --until-stdin-ends,
// this process stops the same way when what started it is gone.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Socket } from "node:net";

const stack = spawn(process.execPath, ["dev/stack.ts"], {
  // Its input is the pipe that closes with this process; what it says
  // and what it complains of go where those of this process go.
  stdio: ["pipe", "inherit", "inherit"],
  detached: true,
});
const exited = once(stack, "exit");

// Ends at once whatever is left of the group that the stack leads.
function endAll(): void {
  if (stack.pid === undefined) return;
  try {
    process.kill(-stack.pid, "SIGKILL");
  } catch {
    // Nothing is left of it.
  }
}

// How long after the first one a signal counts as a second, in
// milliseconds: longer than what runs a task takes to tell again, shorter
// than someone takes to.
const AGAIN = 200;
let toldAt: number | undefined;
function tell(): void {
  if (toldAt === undefined) {
    toldAt = Date.now();
    stack.kill("SIGTERM");
  } else if (Date.now() - toldAt > AGAIN) {
    endAll();
  }
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, tell);
}
if (process.argv.includes("--until-stdin-ends")) {
  // Listened to without being a reason to go on once the stack is gone.
  process.stdin.resume();
  if (process.stdin instanceof Socket) process.stdin.unref();
  process.stdin.once("end", tell);
}

const [code, signal] = await exited;
// A stack that ends by itself leaves nothing behind either.
endAll();
// Told to stop before it could take the signal, it stopped all the same.
const stopped = toldAt !== undefined && signal === "SIGTERM";
process.exitCode = code === 0 || stopped ? 0 : 1;
