import type { AgentGrantRepository, SecurityJournal } from "./ports/driven.ts";
import type { RevokeAgent } from "./ports/driving.ts";

export function revokeAgent(deps: {
  readonly agentGrants: Pick<AgentGrantRepository, "revoke">;
  readonly journal: SecurityJournal;
}): RevokeAgent {
  return {
    async execute({ actor, client }) {
      const revoked = await deps.agentGrants.revoke(actor, client);
      if (revoked) deps.journal.record({ kind: "agent-revoked", client });
    },
  };
}
