// How long the process waits for what it does last before it ends, in
// milliseconds, whether that is done or not: whatever never answers holds
// no end. The wait keeps the process alive, to end with its own code.
const PATIENCE = 5_000;

let last: (() => Promise<unknown>) | undefined;

// What the process does last, whichever way it ends: the preload of its
// telemetry sends what it holds.
export function lastly(task: () => Promise<unknown>): void {
  last = task;
}

// Ends the process with code, or with process.exitCode unless given, once
// what it does last is done or its patience is over. Ends it at once when
// there is nothing to do last, or when it is told to end again meanwhile.
export function exit(code?: number): Promise<never> {
  // Node takes an undefined code for 0, and not for process.exitCode.
  const ending = () => process.exit(code ?? process.exitCode);
  const task = last;
  last = undefined;
  if (task === undefined) return ending();
  return Promise.race([
    Promise.try(task),
    new Promise((resolve) => setTimeout(resolve, PATIENCE)),
  ]).then(ending, ending);
}

// For a process whose work is done: ends it as exit does, or leaves it to
// end by itself when there is nothing to do last.
export function end(): Promise<never> | undefined {
  return last === undefined ? undefined : exit();
}
