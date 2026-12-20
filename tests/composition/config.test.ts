import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/composition/config.ts";

const env = {
  DRAFTBOX_DOMAIN: "draft-box.x.example",
  DRAFTBOX_CREATORS: "owner@example.com, Second@Example.com",
};

describe("parseConfig", () => {
  test("reads the domain and who may create spaces", () => {
    expect(parseConfig(env)).toEqual({
      ok: true,
      value: {
        domain: "draft-box.x.example",
        creators: new Set(["owner@example.com", "second@example.com"]),
      },
    });
  });

  test.each([
    ["none", {}],
    ["a single label", { DRAFTBOX_DOMAIN: "localhost" }],
    ["a URL", { DRAFTBOX_DOMAIN: "https://draftbox.example" }],
    ["a port", { DRAFTBOX_DOMAIN: "draftbox.example:8080" }],
    ["capitals", { DRAFTBOX_DOMAIN: "Draftbox.example" }],
    ["an empty label", { DRAFTBOX_DOMAIN: "draftbox..example" }],
    ["a final dot", { DRAFTBOX_DOMAIN: "draftbox.example." }],
    ["a first dot", { DRAFTBOX_DOMAIN: ".draftbox.example" }],
    ["a label that starts with a hyphen", { DRAFTBOX_DOMAIN: "-a.example" }],
    ["a label that ends with a hyphen", { DRAFTBOX_DOMAIN: "a-.example" }],
    ["a last label that starts with a hyphen", { DRAFTBOX_DOMAIN: "a.-b" }],
    ["a last label that ends with a hyphen", { DRAFTBOX_DOMAIN: "a.b-" }],
  ])("refuses a domain that is %s", (_, domain) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_DOMAIN: undefined, ...domain }),
    ).toEqual({
      ok: false,
      error: "invalid-domain",
    });
  });

  test.each([
    ["no list", undefined],
    ["an empty list", ""],
    ["an entry that is no address", "owner@example.com,nobody"],
    ["an empty entry", "owner@example.com,"],
  ])("refuses %s of creators", (_, creators) => {
    expect(parseConfig({ ...env, DRAFTBOX_CREATORS: creators })).toEqual({
      ok: false,
      error: "invalid-creators",
    });
  });
});
