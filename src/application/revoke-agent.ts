import type { AgentGrantRepository } from "./ports/driven.ts";
import type { RevokeAgent } from "./ports/driving.ts";

export function revokeAgent(deps: {
  readonly agentGrants: Pick<AgentGrantRepository, "revoke">;
}): RevokeAgent {
  return {
    execute: ({ actor, client }) => deps.agentGrants.revoke(actor, client),
  };
}
