import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  type AgentScope,
  allowed,
  clientOf,
  parseClientId,
  personBehind,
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
  test("lets an agent act with a scope it holds, and with no other", () => {
    fc.assert(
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
    expect(personBehind(person)).toBe(person);
    expect(clientOf(person)).toBeUndefined();
  });

  test("has the rights of the person an agent acts for, through its client", () => {
    expect(personBehind(agent)).toBe(person);
    expect(clientOf(agent)).toBe(client);
  });
});
