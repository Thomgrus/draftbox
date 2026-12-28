import { expect, test } from "vitest";
import { spendAllowance } from "../../src/application/spend-allowance.ts";
import {
  type ConnectingScope,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { owner } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const START = new Date("2026-03-01T12:00:00Z");
const agent = {
  person: owner,
  client: unwrap(parseClientId("https://agent.example/client.json")),
  grant: unwrap(parseGrantId("g1")),
  scopes: new Set(["read", "publish"] as const),
};

function setup() {
  let now = START;
  const { execute } = spendAllowance(inMemoryStore({}, () => now));
  return {
    // How many calls in a row may go on, and what the next one is told.
    async allowed(scope: ConnectingScope) {
      for (let calls = 0; calls <= LIMITS.agentAllowance; calls += 1) {
        const wait = await execute({ agent, scope });
        if (wait !== undefined) return { calls, wait };
      }
      return "all";
    },
    after(milliseconds: number) {
      now = new Date(START.getTime() + milliseconds);
    },
  };
}

test("lets an agent go on until its allowance is spent, then once its window is over", async () => {
  const { allowed, after } = setup();

  expect(await allowed("read")).toEqual({
    calls: LIMITS.agentAllowance,
    wait: 60,
  });
  after(LIMITS.agentAllowanceTime - 1);
  expect(await allowed("read")).toEqual({ calls: 0, wait: 1 });
  after(LIMITS.agentAllowanceTime);
  expect(await allowed("read")).toEqual({
    calls: LIMITS.agentAllowance,
    wait: 60,
  });
});

test("counts what publishes for ten times what reads", async () => {
  const { allowed } = setup();

  expect(await allowed("publish")).toMatchObject({
    calls: LIMITS.agentAllowance / 10,
  });
});

// Whole seconds, none of which may end before the window does.
test("rounds the wait up", async () => {
  const { allowed, after } = setup();
  await allowed("read");

  after(1500);

  expect(await allowed("read")).toEqual({ calls: 0, wait: 59 });
});
