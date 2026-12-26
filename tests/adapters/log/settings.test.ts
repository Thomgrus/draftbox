import { describe, expect, test } from "vitest";
import { parseLogLevel } from "../../../src/adapters/log/settings.ts";

describe("the level of the logs", () => {
  test("is info unless told otherwise", () => {
    expect(parseLogLevel({})).toEqual({ ok: true, value: "info" });
  });

  test.each(["trace", "debug", "info", "warn", "error", "fatal"])(
    "is %s when told so",
    (level) => {
      expect(parseLogLevel({ DRAFTBOX_LOG_LEVEL: level })).toEqual({
        ok: true,
        value: level,
      });
    },
  );

  test.each([
    ["empty", ""],
    ["in capitals", "INFO"],
    ["a number", "30"],
    ["silent", "silent"],
    ["a name that every object has", "constructor"],
  ])("is refused when %s", (_, level) => {
    expect(parseLogLevel({ DRAFTBOX_LOG_LEVEL: level })).toEqual({
      ok: false,
      error: "invalid-log-level",
    });
  });
});
