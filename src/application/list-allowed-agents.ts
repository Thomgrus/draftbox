import { byClient } from "../domain/agent-grant.ts";
import type { AgentGrantRepository } from "./ports/driven.ts";
import type { ListAllowedAgents } from "./ports/driving.ts";

export function listAllowedAgents(deps: {
  readonly agentGrants: Pick<AgentGrantRepository, "usableOf">;
}): ListAllowedAgents {
  return {
    async execute({ actor }) {
      return byClient(await deps.agentGrants.usableOf(actor));
    },
  };
}
