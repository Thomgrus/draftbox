import { AGENT_SCOPES } from "../../../../domain/agent.ts";
import type { AgentGrant } from "../../../../domain/agent-grant.ts";
import {
  agentCan,
  agentLastAllowed,
  agentsDetail,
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
import { ClientFacts, DOES } from "./client.tsx";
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
  const { host } = new URL(agent.client);
  // What a screen reader tells its buttons by, apart from their line.
  const named = agent.name === undefined ? host : `${agent.name} (${host})`;
  return (
    <li>
      <dl class="facts">
        <ClientFacts language={language} client={{ name: agent.name, host }} />
        <dt>{agentCan[language]}</dt>
        {AGENT_SCOPES.filter((scope) => agent.scopes.has(scope)).map(
          (scope) => (
            <dd>{DOES[scope][language]}</dd>
          ),
        )}
        <dt>{agentLastAllowed[language]}</dt>
        <dd>
          <Day language={language} date={agent.allowedAt} />
        </dd>
        <dt>{agentUntil[language]}</dt>
        <dd>
          <Day language={language} date={agent.endsAt} />
        </dd>
      </dl>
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
