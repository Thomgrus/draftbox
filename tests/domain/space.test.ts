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
    ["the wrong length", "k3x9q2m7a1b"],
    ["uppercase letters", "K3X9Q2M7A1B4"],
  ])("rejects %s", (_, input) => {
    expect(parseSpaceSlug(input)).toEqual({
      ok: false,
      error: "invalid-space-slug",
    });
  });
});
