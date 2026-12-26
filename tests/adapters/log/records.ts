import type { Level } from "pino";
import { openLogger } from "../../../src/adapters/log/logger.ts";

// A logger at level whose lines are kept: as written, and as records.
export function recorder(level: Level = "trace") {
  const lines: string[] = [];
  const log = openLogger(level, { write: (line) => void lines.push(line) });
  return {
    log,
    lines,
    records: (): unknown[] => lines.map((line) => JSON.parse(line)),
  };
}
