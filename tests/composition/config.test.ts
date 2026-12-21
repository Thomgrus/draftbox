import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/composition/config.ts";

const env = {
  DRAFTBOX_ORIGIN: "https://draftbox.example",
  DRAFTBOX_CREATORS: "owner@example.com, Second@Example.com",
};

describe("parseConfig", () => {
  test("reads where the application answers and who may create spaces", () => {
    expect(parseConfig(env)).toEqual({
      ok: true,
      value: {
        origin: "https://draftbox.example",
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
    ["missing-origin", { DRAFTBOX_CREATORS: env.DRAFTBOX_CREATORS }],
    ["missing-creators", { DRAFTBOX_ORIGIN: env.DRAFTBOX_ORIGIN }],
  ])("says %s of a variable that is not set", (error, partial) => {
    expect(parseConfig(partial)).toEqual({ ok: false, error });
  });
});
