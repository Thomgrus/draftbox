import type { Stopwatch } from "../../application/ports/driven.ts";

export const systemStopwatch: Stopwatch = {
  elapsed: () => performance.now(),
};
