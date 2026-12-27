import type { AgentGrantRepository } from "../../src/application/ports/driven.ts";
import type { AgentGrant } from "../../src/domain/agent-grant.ts";
import type { Email } from "../../src/domain/email.ts";
import type { Allowed } from "../contracts/agent-grant-repository.ts";

const at = (from: Date, seconds: number) =>
  new Date(from.getTime() + seconds * 1000);

export function inMemoryAgentGrants(now: () => Date = () => new Date()): {
  readonly repository: AgentGrantRepository;
  // Stands for the authorization server, once a person allowed a client.
  readonly allow: (allowed: Allowed) => Promise<void>;
} {
  let kept: readonly (Allowed & { readonly from: Date })[] = [];
  function usable({
    from,
    lasts,
    holds,
    person: _,
    ...grant
  }: (typeof kept)[number]): AgentGrant[] {
    const ends = holds
      .filter((held) => !held.used && at(from, held.lasts) > now())
      .map((held) => at(from, held.kind === "AccessToken" ? held.lasts : lasts))
      .sort((a, b) => a.getTime() - b.getTime());
    const endsAt = ends.at(-1);
    return endsAt === undefined || at(from, lasts) <= now()
      ? []
      : [{ ...grant, endsAt }];
  }
  return {
    repository: {
      usableOf: async (person: Email) =>
        kept.filter((each) => each.person === person).flatMap(usable),
      async revoke(person, client) {
        kept = kept.filter(
          (each) => each.person !== person || each.client !== client,
        );
      },
    },
    async allow(allowed) {
      kept = [...kept, { ...allowed, from: now() }];
    },
  };
}
