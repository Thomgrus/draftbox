import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  AGENT_SCOPES,
  acting,
  allowed,
  clientNameOf,
  connecting,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";

const invalid = { ok: false, error: "invalid-client-id" };

describe("parseClientId", () => {
  test.each([
    ["the address of a document", "https://agent.example/client.json"],
    // As the clients that people use the most publish theirs.
    ["one with no extension", "https://agent.example/oauth/client-metadata"],
    ["one with a query", "https://agent.example/c.json?for=a&at=%2Fb+c"],
    ["one at a port", "https://agent.example:8443/c"],
    ["one of a host that is not in ASCII", "https://xn--caf-dma.example/c"],
  ])("accepts %s", (_, input) => {
    expect(parseClientId(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    ["nothing", ""],
    ["what is no address", "s6BhdRkqt3"],
    ["an address that is not encrypted", "http://agent.example/c"],
    ["a name and a password", "https://a:b@agent.example/c"],
    ["a fragment", "https://agent.example/c#a"],
    ["a host in capitals", "https://Agent.example/c"],
    ["a scheme in capitals", "HTTPS://agent.example/c"],
    ["the port that goes without saying", "https://agent.example:443/c"],
    ["a host with an escape", "https://%61gent.example/c"],
    ["a host outside ASCII", "https://café.example/c"],
    ["a question mark that nothing follows", "https://agent.example/c?"],
    ["a query with a character to escape", "https://agent.example/c?q='"],
    ["a path with a character to escape", "https://agent.example/é"],
    ["a path that goes back up", "https://agent.example/a/../c"],
    ["a space around it", " https://agent.example/c"],
  ])("rejects %s", (_, input) => {
    expect(parseClientId(input)).toEqual(invalid);
  });

  test("accepts 2048 characters and rejects 2049", () => {
    const longest = "https://agent.example/".padEnd(2048, "c");

    expect(parseClientId(longest)).toEqual({ ok: true, value: longest });
    expect(parseClientId(`${longest}c`)).toEqual(invalid);
  });
});

describe("parseGrantId", () => {
  test("takes any name but none", () => {
    expect(parseGrantId("aB3-_x")).toEqual({ ok: true, value: "aB3-_x" });
    expect(parseGrantId("")).toEqual({ ok: false, error: "invalid-grant-id" });
  });
});

const person = unwrap(parseEmail("owner@example.com"));
const client = unwrap(parseClientId("https://agent.example/client.json"));
const grant = unwrap(parseGrantId("approval-1"));
const scope = fc.constantFrom(...AGENT_SCOPES);

describe("allowed", () => {
  test("lets an agent act with a scope it holds, and with no other", async () => {
    await fc.assert(
      fc.property(fc.uniqueArray(scope), scope, (held, asked) => {
        const agent = { person, client, grant, scopes: new Set(held) };

        expect(allowed(agent, asked)).toEqual(
          held.includes(asked)
            ? { ok: true, value: agent }
            : { ok: false, error: "scope-missing" },
        );
      }),
    );
  });
});

describe("an actor", () => {
  const agent = unwrap(
    allowed({ person, client, grant, scopes: new Set(["read"]) }, "read"),
  );

  test("has the rights of the person, who acts through no client", () => {
    expect(acting(person)).toStrictEqual({ person, client: undefined });
  });

  test("has the rights of the person an agent acts for, through its client", () => {
    expect(acting(agent)).toStrictEqual({ person, client });
  });
});

describe("clientNameOf", () => {
  test.each([
    ["a name", "Example Agent", "Example Agent"],
    ["a name of one character", "a", "a"],
    [
      "a name between spaces, without them",
      "  Example Agent\n",
      "Example Agent",
    ],
    ["a name of 100 characters", "a".repeat(100), "a".repeat(100)],
    ["a name in another script", "وكيل", "وكيل"],
    ["a joiner that Persian is spelled with", "می\u200cخواهم", "می\u200cخواهم"],
    ["a joiner that Hindi is spelled with", "क्\u200dष", "क्\u200dष"],
    ["one emoji of several joined", "👩\u200d💻", "👩\u200d💻"],
    ["a number", "7", "7"],
    ["signs of punctuation", "!?", "!?"],
  ])("shows %s", (_, input, name) => {
    expect(clientNameOf(input)).toBe(name);
  });

  test.each([
    ["none", undefined],
    ["nothing", ""],
    ["spaces alone", "   "],
    ["a name of 101 characters", "a".repeat(101)],
    ["a name on two lines", "Example\nAgent"],
    ["joiners alone", "\u200c\u200d"],
    ["a letter of Korean that shows nothing", "\u3164"],
    ["the blank of braille", "\u2800"],
    ["accents on no letter", "\u0301"],
    ["a name with a space of no width", "Example\u2060Agent"],
    ["a name that turns the direction round", "Example\u202etnegA"],
    ["a name with words hidden in tags", "Agent\u{e0041}\u{e0042}"],
  ])("shows nothing of %s", (_, input) => {
    expect(clientNameOf(input)).toBeUndefined();
  });
});

describe("connecting", () => {
  test("gives every scope there is, in its own order", () => {
    expect(connecting("create-space publish read")).toEqual([
      "read",
      "publish",
      "create-space",
    ]);
  });

  test("gives reading and publishing to a client that also asks for deleting, as older versions told it to", () => {
    expect(connecting("read publish delete")).toEqual(["read", "publish"]);
  });

  test.each([
    ["one scope alone", "publish", ["publish"]],
    [
      "scopes in another order, in its own",
      "publish read",
      ["read", "publish"],
    ],
    ["a scope asked twice, once", "read read", ["read"]],
    ["deleting alone, nothing", "delete", []],
    ["nothing, nothing", "", []],
    ["no scope, reading alone", undefined, ["read"]],
    ["creating spaces alone", "create-space", ["create-space"]],
    ["a scope it does not know, nothing", "admin", []],
    ["a name that holds the one of a scope, nothing", "reader read-all", []],
    ["scopes that no space separates, nothing", "read,publish", []],
  ])("gives of %s", (_, asked, given) => {
    expect(connecting(asked)).toEqual(given);
  });

  test("gives no scope that was not asked for, whatever is asked", async () => {
    await fc.assert(
      fc.property(fc.array(fc.string()), (asked) => {
        const given = connecting(asked.join(" "));

        expect(given.every((one) => asked.includes(one))).toBe(true);
      }),
    );
  });
});
