import { expect, test } from "vitest";
import { clientNameOf, parseClientId } from "../../src/domain/agent.ts";
import { type AgentGrant, byClient } from "../../src/domain/agent-grant.ts";
import { unwrap } from "../unwrap.ts";

const clientAt = (host: string) =>
  unwrap(parseClientId(`https://${host}/client.json`));
const day = (n: number) => new Date(Date.UTC(2026, 2, n));

const grant = (
  host: string,
  allowed: number,
  more: Partial<AgentGrant> = {},
): AgentGrant => ({
  client: clientAt(host),
  name: clientNameOf(host),
  scopes: new Set(["read"]),
  allowedAt: day(allowed),
  endsAt: day(allowed + 30),
  ...more,
});

test("puts the grants of a client together: its last name, all it can do, and until the last of them ends", () => {
  const first = grant("agent.example", 1, {
    name: clientNameOf("Before"),
    scopes: new Set(["publish"]),
  });
  const last = grant("agent.example", 9, { name: clientNameOf("After") });
  // Allowed in between, and ended sooner than the first.
  const short = grant("agent.example", 5, { endsAt: day(6) });

  expect(byClient([first, last, short])).toEqual([
    { ...last, scopes: new Set(["read", "publish"]) },
  ]);
});

test("keeps the end of an earlier grant that ends after the last one", () => {
  const long = grant("agent.example", 1);
  const last = grant("agent.example", 9, { endsAt: day(10) });

  expect(byClient([last, long])).toEqual([{ ...last, endsAt: long.endsAt }]);
});

test("tells the clients apart, the last allowed first, then by client", () => {
  const a = grant("a.example", 5);
  const b = grant("b.example", 5);
  const early = grant("0.example", 1);
  const late = grant("z.example", 9);

  expect(byClient([b, early, a, late])).toEqual([late, a, b, early]);
  expect(byClient([])).toEqual([]);
});
