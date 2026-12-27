// Loaded first into the application or the sweep, through NODE_OPTIONS:
// rejects a promise that nothing awaits when the process is sent SIGUSR2,
// or once it has nothing left to do.
function reject(): void {
  void Promise.reject(new Error("nothing awaits this"));
}

process.once("SIGUSR2", reject);
process.once("beforeExit", reject);
