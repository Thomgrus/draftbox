import { type DestinationStream, type Level, type Logger, pino } from "pino";

// Writes a JSON line for each record to the destination, standard output
// unless told otherwise. What was thrown goes under err, with its causes:
// what an error holds is for the adapter that throws it to keep clean.
export function openLogger(
  level: Level,
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level,
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
      serializers: { err: pino.stdSerializers.errWithCause },
    },
    destination,
  );
}

// A logger of what OpenTelemetry tells of itself, as records of log at the
// level it tells at, verbose as trace. What it gives with its message goes
// under args, an error with its causes.
export function diagnostics(log: Logger) {
  const at =
    (level: Level) =>
    (message: string, ...args: unknown[]) =>
      log[level](
        {
          args: args.map((arg) =>
            arg instanceof Error ? pino.stdSerializers.errWithCause(arg) : arg,
          ),
        },
        message,
      );
  return {
    error: at("error"),
    warn: at("warn"),
    info: at("info"),
    debug: at("debug"),
    verbose: at("trace"),
  };
}
