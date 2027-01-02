import { hostname } from "node:os";
import { expect, test } from "vitest";
import { securityJournal } from "../../../src/adapters/log/security-journal.ts";
import type { SecurityEvent } from "../../../src/application/ports/security-event.ts";
import { parseClientId } from "../../../src/domain/agent.ts";
import { parsePrototypeId } from "../../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../../src/domain/space.ts";
import { unwrap } from "../../unwrap.ts";
import { recorder } from "./records.ts";

const space = unwrap(parseSpaceSlug("k3x9q2m7a1b4"));
const prototype = unwrap(parsePrototypeId("p1aaaaaaaaaa"));
const client = unwrap(
  parseClientId("https://agent.example/of/alice?for=alice@example.com"),
);
const whole = { space, target: { scope: "space" } } as const;
const one = {
  space,
  target: { scope: "prototype", prototypeId: prototype },
} as const;

test.each<[SecurityEvent, object]>([
  [
    { kind: "signed-in" },
    { level: "info", event: "authn_login_success", msg: "someone signed in" },
  ],
  [
    { kind: "sign-in-refused" },
    { level: "warn", event: "authn_login_fail", msg: "a sign-in was refused" },
  ],
  [
    { kind: "founding-refused", client: undefined },
    { level: "warn", event: "authz_fail", msg: "founding a space was refused" },
  ],
  [
    { kind: "founding-refused", client },
    {
      level: "warn",
      event: "authz_fail",
      client: "agent.example",
      msg: "founding a space was refused",
    },
  ],
  [
    { kind: "access-refused", ...whole },
    { level: "warn", event: "authz_fail", space, msg: "access was refused" },
  ],
  [
    { kind: "access-refused", ...one },
    {
      level: "warn",
      event: "authz_fail",
      space,
      prototype,
      msg: "access was refused",
    },
  ],
  [
    { kind: "access-granted", ...one },
    {
      level: "info",
      event: "authz_change",
      change: "granted",
      space,
      prototype,
      msg: "access was given",
    },
  ],
  [
    { kind: "access-revoked", ...whole },
    {
      level: "info",
      event: "authz_change",
      change: "revoked",
      space,
      msg: "access was taken back",
    },
  ],
  [
    { kind: "made-public", space, prototypeId: prototype },
    {
      level: "info",
      event: "authz_change",
      change: "made-public",
      space,
      prototype,
      msg: "a prototype was made public",
    },
  ],
  [
    { kind: "made-private", space, prototypeId: prototype },
    {
      level: "info",
      event: "authz_change",
      change: "made-private",
      space,
      prototype,
      msg: "a prototype was made private",
    },
  ],
  [
    { kind: "agent-allowed", client, scopes: ["read", "publish"] },
    {
      level: "info",
      event: "authn_token_created",
      client: "agent.example",
      scopes: "read publish",
      msg: "an agent was allowed",
    },
  ],
  [
    { kind: "agent-revoked", client },
    {
      level: "info",
      event: "authn_token_revoked",
      client: "agent.example",
      msg: "an agent was revoked",
    },
  ],
  [
    { kind: "agent-founded", client, space },
    {
      level: "info",
      event: "authz_change",
      change: "founded",
      client: "agent.example",
      space,
      msg: "an agent founded a space",
    },
  ],
  [
    { kind: "access-proposed", client, space, prototypeId: prototype },
    {
      level: "info",
      event: "authz_change",
      change: "proposed",
      client: "agent.example",
      space,
      prototype,
      msg: "an agent proposed to give access",
    },
  ],
  [
    { kind: "agent-token-reused", client },
    {
      level: "warn",
      event: "authn_token_reuse",
      client: "agent.example",
      msg: "a token came back once used, and its grant is over",
    },
  ],
])("writes $kind by its name in the vocabulary of OWASP", (event, record) => {
  const { log, records } = recorder();

  securityJournal(log).record(event);

  expect(records()).toEqual([
    {
      ...record,
      time: expect.any(String),
      pid: process.pid,
      hostname: hostname(),
    },
  ]);
});
