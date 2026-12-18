import { describe, expect, test } from "vitest";
import { parsePrototypeFilePath } from "../../src/domain/prototype.ts";

describe("parsePrototypeFilePath", () => {
  test("accepts a relative path", () => {
    expect(parsePrototypeFilePath("assets/css/site.css")).toEqual({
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
    expect(parsePrototypeFilePath(input)).toEqual({
      ok: false,
      error: "invalid-prototype-file-path",
    });
  });
});
