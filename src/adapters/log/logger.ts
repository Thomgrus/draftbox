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
