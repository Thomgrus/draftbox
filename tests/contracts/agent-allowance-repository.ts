import { describe, expect, test } from "vitest";
import type { AgentAllowanceRepository } from "../../src/application/ports/driven.ts";
import { parseClientId } from "../../src/domain/agent.ts";
import { unwrap } from "../unwrap.ts";
import { guest, owner } from "./store.ts";

// Hands over a storage that holds nothing, on a clock that stands still.
export type OpenAllowances = () => Promise<{
  readonly store: { readonly agentAllowances: AgentAllowanceRepository };
  // Sets the clock that many seconds after it was opened.
  readonly after: (seconds: number) => void;
}>;

const client = unwrap(parseClientId("https://agent.example/client.json"));
const other = unwrap(parseClientId("https://other.example/client.json"));
const agent = { person: owner, client };
const MINUTE = 60_000;

export function agentAllowanceRepositoryContract(open: OpenAllowances): void {
  describe("AgentAllowanceRepository", () => {
    test("adds up what an agent spends until its window is over, then begins anew", async () => {
      const { store, after } = await open();
      const spend = (cost: number) =>
        store.agentAllowances.spend(agent, cost, MINUTE);

      expect(await spend(3)).toEqual({ spent: 3, left: MINUTE });
      after(59);
      expect(await spend(2)).toEqual({ spent: 5, left: 1000 });
      after(60);
      expect(await spend(4)).toEqual({ spent: 4, left: MINUTE });
      after(61);
      expect(await spend(1)).toEqual({ spent: 5, left: 59_000 });
    });

    test("counts apart the clients of a person and the people of a client", async () => {
      const { store } = await open();
      const spend = (of: Parameters<AgentAllowanceRepository["spend"]>[0]) =>
        store.agentAllowances.spend(of, 1, MINUTE);
      await spend(agent);

      expect(await spend({ person: owner, client: other })).toMatchObject({
        spent: 1,
      });
      expect(await spend({ person: guest, client })).toMatchObject({
        spent: 1,
      });
      expect(await spend(agent)).toMatchObject({ spent: 2 });
    });

    test("loses none of what is spent at once", async () => {
      const { store } = await open();
      const each = Array.from({ length: 30 }, (_, n) => n + 1);

      const told = await Promise.all(
        each.map(() => store.agentAllowances.spend(agent, 1, MINUTE)),
      );

      expect(told.map(({ spent }) => spent).sort((a, b) => a - b)).toEqual(
        each,
      );
    });

    test("deletes the windows that are over, and no other", async () => {
      const { store, after } = await open();
      const kept = { person: owner, client: other };
      await store.agentAllowances.spend(agent, 1, MINUTE);
      await store.agentAllowances.spend(kept, 1, MINUTE + 1);
      after(60);

      await store.agentAllowances.deleteOver();

      // Told of what is stored, whether it is over or not.
      after(0);
      expect(await store.agentAllowances.spend(agent, 1, MINUTE)).toMatchObject(
        { spent: 1 },
      );
      expect(await store.agentAllowances.spend(kept, 1, MINUTE)).toMatchObject({
        spent: 2,
      });
    });
  });
}
