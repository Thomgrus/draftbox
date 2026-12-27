import type { ClientName, ConnectingScope } from "../../../../domain/agent.ts";
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import {
  agentAccount,
  agentAnswerGoesTo,
  agentAsksTo,
  agentDescribedAt,
  agentKeepsFor,
  agentName,
  agentNameUnchecked,
  agentNoName,
  agentOnThisComputer,
  agentOnThisComputerDetail,
  agentPublishes,
  agentReads,
  agentRequestTitle,
  allow,
  type Message,
  refuse,
} from "../messages.ts";
import { agentRequestPath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// What a client asks of someone, as the page that asks them shows it.
export type AgentRequest = {
  readonly client: {
    // What the client calls itself: nothing vouches for it.
    readonly name: ClientName | undefined;
    // The host of the document that describes the client.
    readonly host: string;
  };
  // What saying yes gives, of what the client asks.
  readonly scopes: readonly ConnectingScope[];
};

// Who gets the answer: a host or the scheme of an application and, when that
// is on this computer, whether it is a program that listens or an application
// that the browser opens.
export type AnswerGoes = {
  readonly to: string;
  readonly local: "listener" | "application" | undefined;
};

// What each scope lets a client do, in plain words.
const ASKS = {
  read: agentReads,
  publish: agentPublishes,
} satisfies Record<ConnectingScope, Message>;

const DAY = 24 * 60 * 60 * 1000;

// The question put to someone before a client acts for them: who asks, as
// far as it can be known, where the answer goes, what is asked, and the
// two answers, neither made to look like the one to give.
export function AgentRequestPage(props: {
  readonly frame: Frame;
  // What the authorization server knows the request by.
  readonly uid: string;
  // Who is asked, signed in.
  readonly person: Email;
  readonly request: AgentRequest;
  readonly redirect: AnswerGoes;
}) {
  const { frame, request, redirect } = props;
  const { language } = frame;
  const { client } = request;
  return (
    <Layout frame={frame} title={agentRequestTitle}>
      <h1>{agentRequestTitle[language]}</h1>
      <dl class="facts">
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
        <dt>{agentAnswerGoesTo[language]}</dt>
        <dd>{redirect.to}</dd>
        <dt>{agentAccount[language]}</dt>
        <dd>{props.person}</dd>
      </dl>
      {redirect.local ? (
        <p class="notice">
          <strong>{agentOnThisComputer[language]}</strong>
          {agentOnThisComputerDetail[language]}
        </p>
      ) : null}
      <h2>{agentAsksTo[language]}</h2>
      <ul>
        {request.scopes.map((scope) => (
          <li>{ASKS[scope][language]}</li>
        ))}
      </ul>
      <p>{agentKeepsFor(LIMITS.agentGrantAge / DAY)[language]}</p>
      <form class="choice" method="post" action={agentRequestPath(props.uid)}>
        <button class="button" type="submit" name="decision" value="allow">
          {allow[language]}
        </button>
        <button class="button" type="submit" name="decision" value="refuse">
          {refuse[language]}
        </button>
      </form>
    </Layout>
  );
}
