import { LIMITS } from "../domain/limits.ts";
import type { AgentAllowanceRepository } from "./ports/driven.ts";
import type { SpendAllowance } from "./ports/driving.ts";

export function spendAllowance(deps: {
  readonly agentAllowances: Pick<AgentAllowanceRepository, "spend">;
}): SpendAllowance {
  return {
    async execute({ agent, scope }) {
      const { spent, left } = await deps.agentAllowances.spend(
        agent,
        LIMITS.agentCallCost[scope],
        LIMITS.agentAllowanceTime,
      );
      return spent > LIMITS.agentAllowance ? Math.ceil(left / 1000) : undefined;
    },
  };
}
