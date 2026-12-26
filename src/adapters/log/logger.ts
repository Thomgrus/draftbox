import { DrizzleQueryError } from "drizzle-orm";
import { type DestinationStream, type Level, type Logger, pino } from "pino";

// Drizzle spells the parameters of a query that failed in its message, and
// so in its stack: what a row holds, an e-mail address or a session's id.
// The parameters themselves go by redaction.
function withoutParameters(error: DrizzleQueryError) {
  const serialized = pino.stdSerializers.errWithCause(error);
  const message = `Failed query: ${error.query}`;
  return {
    ...serialized,
    message,
    stack: serialized.stack.replace(serialized.message, message),
  };
}

// Writes a JSON line for each record to the destination, standard output
// unless told otherwise. What was thrown goes under err, where the
// serializer and the redaction look for it.
export function openLogger(
  level: Level,
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level,
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
      serializers: {
        // Handed whatever was thrown: errWithCause leaves what is not an
        // error as it is.
        err: (error: Error) =>
          error instanceof DrizzleQueryError
            ? withoutParameters(error)
            : pino.stdSerializers.errWithCause(error),
      },
      redact: [
        "err.params",
        // What Postgres adds to its message, which can spell a row: on its
        // own, and under a query that Drizzle failed.
        "err.detail",
        "err.cause.detail",
      ],
    },
    destination,
  );
}
