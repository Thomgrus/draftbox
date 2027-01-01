import type { Stopwatch } from "./ports/driven.ts";

// Whether fewer than that many milliseconds have gone by since it was
// made.
export function within(stopwatch: Stopwatch, time: number): () => boolean {
  const from = stopwatch.elapsed();
  return () => stopwatch.elapsed() - from < time;
}
