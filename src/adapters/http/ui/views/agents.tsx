import { AGENT_SCOPES } from "../../../../domain/agent.ts";
import type { AgentGrant } from "../../../../domain/agent-grant.ts";
import {
  agentLastAllowed,
  agentNoName,
  agentsDetail,
  agentsNamesUnchecked,
  agentsTitle,
  agentUntil,
  type Message,
  noAgents,
  revoke,
  revokeAccess,
  revokeAccessDetail,
  revokeAccessOf,
  revokeNamed,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { AGENT_REVOCATION } from "../routes.ts";
import { addressOf, ClientAddress, DOES } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";
import { dayOf } from "./parts.tsx";

function Day(props: { readonly language: Language; readonly date: Date }) {
  return (
    <time datetime={props.date.toISOString()}>
      {dayOf(props.date, props.language)}
    </time>
  );
}

// A client that someone allowed, and the way to revoke it. That can be
// undone, by allowing it again: it takes a second click and no page.
function Agent(props: {
  readonly language: Language;
  readonly agent: AgentGrant;
}) {
  const { language, agent } = props;
  const describedAt = new URL(agent.client);
  const { host, rest } = addressOf(describedAt);
  const address = `${host}${rest}`;
  // What a screen reader tells its buttons by, apart from their entry.
  const named =
    agent.name === undefined ? address : `${agent.name} (${address})`;
  return (
    <li>
      <h2>
        {agent.name === undefined ? (
          agentNoName[language]
        ) : (
          // Whatever direction its characters ask for stays in it.
          <bdi>{agent.name}</bdi>
        )}
      </h2>
      <p class="hint">
        <ClientAddress describedAt={describedAt} />
      </p>
      <p>
        {AGENT_SCOPES.filter((scope) => agent.scopes.has(scope))
          .map((scope) => DOES[scope][language])
          .join(" ")}
      </p>
      <p class="hint">
        {agentLastAllowed[language]}{" "}
        <Day language={language} date={agent.allowedAt} />.{" "}
        {agentUntil[language]} <Day language={language} date={agent.endsAt} />.
      </p>
      <details>
        <summary aria-label={revokeAccessOf(named)[language]}>
          {revokeAccess[language]}
        </summary>
        <p>{revokeAccessDetail[language]}</p>
        <form method="post" action={AGENT_REVOCATION}>
          <input type="hidden" name="client" value={agent.client} />
          <button
            class="button danger"
            type="submit"
            aria-label={revokeNamed(named)[language]}
          >
            {revoke[language]}
          </button>
        </form>
      </details>
    </li>
  );
}

// The clients that whoever is signed in allowed to act for them and that
// still can.
export function AgentsPage(props: {
  readonly frame: Frame;
  readonly agents: readonly AgentGrant[];
}) {
  const { frame, agents } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  return (
    <Layout frame={frame} title={agentsTitle}>
      <h1>{say(agentsTitle)}</h1>
      {agents.length === 0 ? (
        <p class="none">{say(noAgents)}</p>
      ) : (
        <>
          <p>{say(agentsDetail)}</p>
          <p>{say(agentsNamesUnchecked)}</p>
          <ul class="list agents">
            {agents.map((agent) => (
              <Agent language={language} agent={agent} />
            ))}
          </ul>
        </>
      )}
    </Layout>
  );
}
