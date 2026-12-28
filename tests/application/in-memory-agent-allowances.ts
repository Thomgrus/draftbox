import type { AgentAllowanceRepository } from "../../src/application/ports/driven.ts";

type Window = { readonly spent: number; readonly endsAt: number };

export function inMemoryAgentAllowances(
  now: () => Date,
): AgentAllowanceRepository {
  const windows = new Map<string, Window>();
  const over = ({ endsAt }: Window) => endsAt <= now().getTime();
  return {
    async spend({ person, client }, cost, lasts) {
      const key = `${person} ${client}`;
      const held = windows.get(key);
      const { spent, endsAt } =
        held === undefined || over(held)
          ? { spent: 0, endsAt: now().getTime() + lasts }
          : held;
      windows.set(key, { spent: spent + cost, endsAt });
      return { spent: spent + cost, left: endsAt - now().getTime() };
    },
    async deleteOver() {
      for (const [key, window] of windows) {
        if (over(window)) windows.delete(key);
      }
    },
  };
}
