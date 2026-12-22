import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/composition/config.ts";

// A host name of that many characters, in labels of the greatest length.
function nameOf(length: number): string {
  const name = `${"a".repeat(63)}.`.repeat(3);
  return `${name}${"a".repeat(length - name.length)}`;
}

const env = {
  DRAFTBOX_ORIGIN: "https://draftbox.example",
  DRAFTBOX_PROTOTYPES_DOMAIN: "prototypes.example",
  DRAFTBOX_CREATORS: "owner@example.com, Second@Example.com",
};

describe("parseConfig", () => {
  test("reads where the application and the prototypes answer, and who may create spaces", () => {
    expect(parseConfig(env)).toEqual({
      ok: true,
      value: {
        origin: "https://draftbox.example",
        prototypesDomain: "prototypes.example",
        creators: new Set(["owner@example.com", "second@example.com"]),
      },
    });
  });

  test.each([
    "https://draftbox.example:8443",
    "http://draftbox.localhost:3000",
    "http://draftbox.localhost",
    `https://${nameOf(253)}`,
  ])("takes %s as an origin", (origin) => {
    expect(parseConfig({ ...env, DRAFTBOX_ORIGIN: origin })).toMatchObject({
      ok: true,
      value: { origin },
    });
  });

  test.each([
    ["a host name alone", "draftbox.example"],
    ["a URL with a path", "https://draftbox.example/"],
    ["a URL with a query", "https://draftbox.example?a=1"],
    ["a URL with a user", "https://user@draftbox.example"],
    ["spelled with capitals", "https://Draftbox.example"],
    ["spelled with the port of its scheme", "https://draftbox.example:443"],
    ["without encryption on another machine", "http://draftbox.example"],
    ["a host that only ends like localhost", "http://draftboxlocalhost"],
    ["of another scheme, even locally", "ftp://draftbox.localhost"],
    ["at a host spelled with its final dot", "https://draftbox.example."],
    ["at an IP address", "https://127.0.0.1"],
    ["at an IP address of version 6", "https://[::1]"],
    ["at a host name that is too long", `https://${nameOf(254)}`],
  ])("refuses an origin that is %s", (_, origin) => {
    expect(parseConfig({ ...env, DRAFTBOX_ORIGIN: origin })).toEqual({
      ok: false,
      error: "invalid-origin",
    });
  });

  test.each([
    "prototypes.localhost",
    "prototype.draftbox.example",
    "box.example",
    "other",
    "a.b",
    "prototypes.fr",
    nameOf(240),
    "1a-b.example",
    "xn--caf-dma.example",
    `${"a".repeat(63)}.example`,
  ])("takes %s as the prototypes domain", (domain) => {
    expect(
      parseConfig({ ...env, DRAFTBOX_PROTOTYPES_DOMAIN: domain }),
    ).toMatchObject({ ok: true, value: { prototypesDomain: domain } });
  });

  test.each([
    ["empty", ""],
    ["an origin", "https://prototypes.example"],
    ["a host with a port", "prototypes.example:8443"],
    ["a host with a path", "prototypes.example/"],
    ["spelled with capitals", "Prototypes.example"],
    ["spelled with a space", "prototypes .example"],
    ["spelled with its final dot", "prototypes.example."],
    ["spelled with an empty label", "prototypes..example"],
    ["spelled with a wildcard", "*.prototypes.example"],
    ["spelled with an underscore", "proto_types.example"],
    ["spelled with an accent", "café.example"],
    ["with a label that starts with a hyphen", "-prototypes.example"],
    ["with a label that ends with a hyphen", "prototypes-.example"],
    ["with a label that is too long", `${"a".repeat(64)}.example`],
    ["an IP address", "127.0.0.1"],
    ["too long to leave room for a prototype's id", nameOf(241)],
    ["a name whose last label starts with a digit", "prototypes.1x"],
    ["a name whose last label only holds a letter", "prototypes.1x.2a"],
  ])("refuses a prototypes domain that is %s", (_, domain) => {
    expect(parseConfig({ ...env, DRAFTBOX_PROTOTYPES_DOMAIN: domain })).toEqual(
      { ok: false, error: "invalid-prototypes-domain" },
    );
  });

  test.each([
    ["the application's own host", "draftbox.example"],
    ["a domain the application's host is under", "example"],
  ])("refuses a prototypes domain that is %s", (_, domain) => {
    expect(
      parseConfig({
        ...env,
        DRAFTBOX_ORIGIN: "https://draftbox.example:8443",
        DRAFTBOX_PROTOTYPES_DOMAIN: domain,
      }),
    ).toEqual({ ok: false, error: "overlapping-prototypes-domain" });
  });

  test.each([
    ["an empty list", ""],
    ["an entry that is no address", "owner@example.com,nobody"],
    ["an empty entry", "owner@example.com,"],
  ])("refuses %s of creators", (_, creators) => {
    expect(parseConfig({ ...env, DRAFTBOX_CREATORS: creators })).toEqual({
      ok: false,
      error: "invalid-creators",
    });
  });

  test.each([
    ["missing-origin", { ...env, DRAFTBOX_ORIGIN: undefined }],
    [
      "missing-prototypes-domain",
      { ...env, DRAFTBOX_PROTOTYPES_DOMAIN: undefined },
    ],
    ["missing-creators", { ...env, DRAFTBOX_CREATORS: undefined }],
  ])("says %s of a variable that is not set", (error, partial) => {
    expect(parseConfig(partial)).toEqual({ ok: false, error });
  });
});
