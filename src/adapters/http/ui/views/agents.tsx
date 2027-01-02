import { AGENT_SCOPES } from "../../../../domain/agent.ts";
import type { AgentGrant } from "../../../../domain/agent-grant.ts";
import type { Standing } from "../../../../domain/space.ts";
import {
  agentLastAllowed,
  agentsDetail,
  agentsDo,
  agentsDoNot,
  agentsNamesUnchecked,
  agentsTitle,
  agentUnnamed,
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
import { addressOf, Can, Cannot, ClientAddress } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";
import { dayOf, Heading } from "./parts.tsx";

function Day(props: { readonly language: Language; readonly date: Date }) {
  return (
    <time datetime={props.date.toISOString()}>
      {dayOf(props.date, props.language)}
    </time>
  );
}

// What was allowed to a client, in the one order that scopes have.
const scopesOf = ({ scopes }: AgentGrant) =>
  AGENT_SCOPES.filter((scope) => scopes.has(scope));

// A client that someone allowed, and the way to revoke it. That can be
// undone, by allowing it again: it takes a second click and no page.
function Agent(props: {
  readonly language: Language;
  readonly agent: AgentGrant;
  // The other clients on the page.
  readonly others: readonly AgentGrant[];
  // Undefined when the page tells what each client can do once for all.
  readonly standing: Standing | undefined;
}) {
  const { language, agent, standing } = props;
  const describedAt = new URL(agent.client);
  const { host, rest } = addressOf(describedAt);
  const address = `${host}${rest}`;
  // What a screen reader tells its buttons by, apart from their entry.
  const named =
    agent.name === undefined ? address : `${agent.name} (${address})`;
  const alike = props.others
    .filter(({ name }) => name === agent.name)
    .map(({ client }) => addressOf(new URL(client)))
    .filter((other) => other.host === host)
    .map((other) => other.rest);
  return (
    <li class="agent">
      {agent.name === undefined ? (
        <h2 class="unnamed">{agentUnnamed[language]}</h2>
      ) : (
        <h2>
          {/* Whatever direction its characters ask for stays in it. */}
          <bdi>{agent.name}</bdi>
        </h2>
      )}
      <p class="hint">
        <ClientAddress describedAt={describedAt} beside={alike} />
      </p>
      <p class="hint">
        {agentLastAllowed[language]}{" "}
        <Day language={language} date={agent.allowedAt} />,{" "}
        {agentUntil[language]} <Day language={language} date={agent.endsAt} />
      </p>
      {standing === undefined ? null : (
        <Can language={language} scopes={scopesOf(agent)} standing={standing} />
      )}
      {/* Of one name, so that the browser keeps one open at a time. */}
      <details name="revocation">
        <summary
          class="revoke danger"
          aria-label={revokeNamed(named)[language]}
        >
          {revoke[language]}
        </summary>
        <p>{revokeAccessDetail[language]}</p>
        <form method="post" action={AGENT_REVOCATION}>
          <input type="hidden" name="client" value={agent.client} />
          <button
            class="button danger"
            type="submit"
            aria-label={revokeAccessOf(named)[language]}
          >
            {revokeAccess[language]}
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
  // What whoever is signed in may do.
  readonly standing: Standing;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { frame, agents, standing } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const [first, ...rest] = agents;
  // What all of them can do, when that is the same for each.
  const common =
    first !== undefined &&
    rest.every(
      ({ scopes }) => scopes.symmetricDifference(first.scopes).size === 0,
    )
      ? scopesOf(first)
      : undefined;
  return (
    <Layout frame={frame} title={agentsTitle}>
      <Heading language={language} title={say(agentsTitle)} />
      {first === undefined ? (
        <p class="none">{say(noAgents)}</p>
      ) : (
        <>
          <p>{say(agentsDetail)}</p>
          <p>{say(agentsNamesUnchecked)}</p>
          <ul class="agents">
            {agents.map((agent) => (
              <Agent
                language={language}
                agent={agent}
                others={agents.filter((other) => other !== agent)}
                standing={common === undefined ? standing : undefined}
              />
            ))}
          </ul>
          {common === undefined ? null : (
            <>
              <h2>{say(agentsDo)}</h2>
              <Can language={language} scopes={common} standing={standing} />
            </>
          )}
          <h2>{say(agentsDoNot)}</h2>
          <Cannot language={language} publicLinks={props.publicLinks} />
        </>
      )}
    </Layout>
  );
}
