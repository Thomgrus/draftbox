import { describe, expect, test } from "vitest";
import { parseDraftFilePath } from "../../src/domain/draft.ts";

describe("parseDraftFilePath", () => {
  test("accepts a relative path", () => {
    expect(parseDraftFilePath("assets/css/site.css")).toEqual({
      ok: true,
      value: "assets/css/site.css",
    });
  });

  test.each([
    ["an absolute path", "/index.html"],
    ["a current-directory segment", "./index.html"],
    ["a parent-directory segment", "../index.html"],
    ["a backslash", "assets\\site.css"],
  ])("rejects %s", (_, input) => {
    expect(parseDraftFilePath(input)).toEqual({
      ok: false,
      error: "invalid-draft-file-path",
    });
  });
});
