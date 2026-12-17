import { describe, expect, test } from "vitest";
import { parseDraftFilePath } from "../../src/domain/draft.ts";

describe("parseDraftFilePath", () => {
  test.each(["index.html", "assets/css/site.css"])("accepts %j", (input) => {
    expect(parseDraftFilePath(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    "",
    "/index.html",
    "assets/",
    "assets//site.css",
    "./index.html",
    "../index.html",
    "assets/../../index.html",
    "assets\\site.css",
  ])("rejects %j", (input) => {
    expect(parseDraftFilePath(input)).toEqual({
      ok: false,
      error: "invalid-draft-file-path",
    });
  });
});
