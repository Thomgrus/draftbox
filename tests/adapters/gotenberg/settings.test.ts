import { describe, expect, test } from "vitest";
import { parseCameraOrigin } from "../../../src/adapters/gotenberg/settings.ts";

describe("where the camera is", () => {
  test.each(["http://camera:3000", "http://camera", "http://[::1]:3000"])(
    "may be %s",
    (origin) => {
      expect(parseCameraOrigin(origin)).toEqual({ ok: true, value: origin });
    },
  );

  test("has to be told", () => {
    expect(parseCameraOrigin(undefined)).toEqual({
      ok: false,
      error: "missing-camera",
    });
  });

  test.each([
    "",
    "camera:3000",
    "https://camera:3000",
    "http://camera:3000/",
    "http://camera:3000/forms",
    "http://user:secret@camera:3000",
  ])("may not be %o", (input) => {
    expect(parseCameraOrigin(input)).toEqual({
      ok: false,
      error: "invalid-camera",
    });
  });
});
