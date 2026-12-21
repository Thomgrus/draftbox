import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/composition/config.ts";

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
  ])("refuses an origin that is %s", (_, origin) => {
    expect(parseConfig({ ...env, DRAFTBOX_ORIGIN: origin })).toEqual({
      ok: false,
      error: "invalid-origin",
    });
  });

  test.each([
    "prototypes.localhost",
    "prototype.draftbox.example",
    "xdraftbox.example",
    "other",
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
