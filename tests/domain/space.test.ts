import { describe, expect, test } from "vitest";
import { parseSpaceSlug } from "../../src/domain/space.ts";

describe("parseSpaceSlug", () => {
  test("accepts twelve lowercase letters or digits", () => {
    expect(parseSpaceSlug("k3x9q2m7a1b4")).toEqual({
      ok: true,
      value: "k3x9q2m7a1b4",
    });
  });

  test.each([
    "",
    "k3x9q2m7a1b",
    "k3x9q2m7a1b4c",
    "K3X9Q2M7A1B4",
    "k3x9-2m7a1b4",
  ])("rejects %j", (input) => {
    expect(parseSpaceSlug(input)).toEqual({
      ok: false,
      error: "invalid-space-slug",
    });
  });
});
