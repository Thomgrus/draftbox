// What the pages tell of a client that acts, or would act, for someone:
// who it is, as far as that is known, and what it can do.
import type { AgentScope, ClientName } from "../../../../domain/agent.ts";
import {
  agentDeletes,
  agentDescribedAt,
  agentName,
  agentNameUnchecked,
  agentNoName,
  agentPublishes,
  agentReads,
  type Message,
} from "../messages.ts";
import type { Language } from "../preferences.ts";

export type Client = {
  // What the client calls itself: nothing vouches for it.
  readonly name: ClientName | undefined;
  // The host of the document that describes the client.
  readonly host: string;
};

// What each scope lets a client do, in plain words.
export const DOES = {
  read: agentReads,
  publish: agentPublishes,
  delete: agentDeletes,
} satisfies Record<AgentScope, Message>;

// The first facts of a list of them: the name of a client, for what it is
// worth, and where it is described.
export function ClientFacts(props: {
  readonly language: Language;
  readonly client: Client;
}) {
  const { language, client } = props;
  return (
    <>
      <dt>{agentName[language]}</dt>
      {client.name === undefined ? (
        <dd>{agentNoName[language]}</dd>
      ) : (
        <dd>
          {/* Whatever direction its characters ask for stays in it. */}
          <bdi>{client.name}</bdi>
          <small>{agentNameUnchecked[language]}</small>
        </dd>
      )}
      <dt>{agentDescribedAt[language]}</dt>
      <dd>{client.host}</dd>
    </>
  );
}
