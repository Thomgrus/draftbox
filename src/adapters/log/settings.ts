import { type Level, pino } from "pino";
import type { Result } from "../../domain/result.ts";

export const DEFAULT_LOG_LEVEL: Level = "info";

// The levels that records are written at: silent, which pino also takes,
// is none of them.
function isLevel(input: string): input is Level {
  return Object.keys(pino.levels.values).includes(input);
}

// DRAFTBOX_LOG_LEVEL names the least severe level that is written.
export function parseLogLevel(env: {
  readonly DRAFTBOX_LOG_LEVEL?: string | undefined;
}): Result<Level, "invalid-log-level"> {
  const { DRAFTBOX_LOG_LEVEL: level = DEFAULT_LOG_LEVEL } = env;
  if (!isLevel(level)) return { ok: false, error: "invalid-log-level" };
  return { ok: true, value: level };
}
