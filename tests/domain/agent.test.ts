import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  AGENT_SCOPES,
  type AgentScope,
  acting,
  allowed,
  clientNameOf,
  connecting,
  parseClientId,
} from "../../src/domain/agent.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";

const invalid = { ok: false, error: "invalid-client-id" };

describe("parseClientId", () => {
  test.each([
    ["an identifier drawn by an authorization server", "s6BhdRkqt3"],
    ["the address of a document", "https://agent.example/client.json"],
    ["the first and the last printable characters of ASCII", " ~"],
  ])("accepts %s", (_, input) => {
    expect(parseClientId(input)).toEqual({ ok: true, value: input });
  });

  test.each([
    ["nothing", ""],
    ["a control character first", "\u001fclient"],
    ["a control character last", "client\u007f"],
    ["a character outside ASCII", "clïent"],
  ])("rejects %s", (_, input) => {
    expect(parseClientId(input)).toEqual(invalid);
  });

  test("accepts 2048 characters and rejects 2049", () => {
    const longest = "c".repeat(2048);

    expect(parseClientId(longest)).toEqual({ ok: true, value: longest });
    expect(parseClientId(`${longest}c`)).toEqual(invalid);
  });
});

const person = unwrap(parseEmail("owner@example.com"));
const client = unwrap(parseClientId("https://agent.example/client.json"));
const scope = fc.constantFrom<AgentScope>("read", "publish", "delete");

describe("allowed", () => {
  test("lets an agent act with a scope it holds, and with no other", async () => {
    await fc.assert(
      fc.property(fc.uniqueArray(scope), scope, (held, asked) => {
        const agent = { person, client, scopes: new Set(held) };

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
    allowed({ person, client, scopes: new Set(["read"]) }, "read"),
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
  test("gives reading and publishing, and nothing else", () => {
    expect(connecting(AGENT_SCOPES.join(" "))).toEqual(["read", "publish"]);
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
        expect(given).not.toContain("delete");
      }),
    );
  });
});
