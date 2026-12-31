import type { AgentGrantRepository, SecurityJournal } from "./ports/driven.ts";
import type { RevokeAgent } from "./ports/driving.ts";

export function revokeAgent(deps: {
  readonly agentGrants: Pick<AgentGrantRepository, "revoke">;
  readonly journal: SecurityJournal;
}): RevokeAgent {
  return {
    async execute({ actor, client }) {
      await deps.agentGrants.revoke(actor, client);
      deps.journal.record({ kind: "agent-revoked", client });
    },
  };
}
