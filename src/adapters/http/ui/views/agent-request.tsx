import type { Child } from "hono/jsx";
import type { AgentScope, ClientName } from "../../../../domain/agent.ts";
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import {
  type Around,
  agentActsAs,
  agentAnswerGoesTo,
  agentDescribedAt,
  agentNameUnchecked,
  agentNoName,
  agentOnThisComputer,
  agentOnThisComputerDetail,
  agentRequestTitle,
  agentRevocable,
  agentWillDo,
  agentWillNotDo,
  allow,
  allowNamed,
  allowUnnamed,
  refuse,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { agentRequestPath } from "../routes.ts";
import { Can, Cannot, ClientAddress, type Rights } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";

// What a client asks of someone, as the page that asks them shows it.
export type AgentRequest = {
  readonly client: {
    // What the client calls itself: nothing vouches for it.
    readonly name: ClientName | undefined;
    // The address of the document that describes the client.
    readonly describedAt: URL;
  };
  // What saying yes gives, of what the client asks.
  readonly scopes: readonly AgentScope[];
};

// Who gets the answer: a host or the scheme of an application and, when that
// is on this computer, whether it is a program that listens or an application
// that the browser opens.
export type AnswerGoes = {
  readonly to: string;
  readonly local: "listener" | "application" | undefined;
};

const DAY = 24 * 60 * 60 * 1000;

function Within(props: {
  readonly language: Language;
  readonly text: Around;
  readonly children: Child;
}) {
  const [before, after] = props.text[props.language];
  return (
    <>
      {before}
      {props.children}
      {after}
    </>
  );
}

// The question put to someone before a client acts for them: who asks and as
// whom it would act, what that lets it do and what it does not, where it
// comes from as far as it can be known, and the two answers, neither made to
// look like the one to give.
export function AgentRequestPage(props: {
  readonly frame: Frame;
  // What the authorization server knows the request by.
  readonly uid: string;
  // Who is asked, signed in, and what they may do.
  readonly person: Email;
  readonly rights: Rights;
  readonly request: AgentRequest;
  readonly redirect: AnswerGoes;
}) {
  const { frame, request, redirect } = props;
  const { language } = frame;
  const { name, describedAt } = request.client;
  return (
    <Layout frame={frame} title={agentRequestTitle}>
      <section class="asked">
        <h1>
          {name === undefined ? (
            <Within language={language} text={allowUnnamed}>
              {describedAt.host}
            </Within>
          ) : (
            <Within language={language} text={allowNamed}>
              {/* Whatever direction its characters ask for stays in it. */}
              <bdi>{name}</bdi>
            </Within>
          )}
        </h1>
        <p>
          {(name === undefined ? agentNoName : agentNameUnchecked)[language]}{" "}
          <Within language={language} text={agentActsAs}>
            <strong>{props.person}</strong>
          </Within>
        </p>
        <h2>{agentWillDo(LIMITS.agentGrantAge / DAY)[language]}</h2>
        <Can
          language={language}
          scopes={request.scopes}
          rights={props.rights}
        />
        <h2>{agentWillNotDo[language]}</h2>
        <Cannot language={language} />
        <dl class="facts">
          <dt>{agentDescribedAt[language]}</dt>
          <dd>
            <ClientAddress describedAt={describedAt} />
          </dd>
          {redirect.local ? null : (
            <>
              <dt>{agentAnswerGoesTo[language]}</dt>
              <dd>{redirect.to}</dd>
            </>
          )}
        </dl>
        {redirect.local ? (
          <p class="notice">
            <strong>
              {agentOnThisComputer[language]} {redirect.to}
            </strong>
            {agentOnThisComputerDetail[language]}
          </p>
        ) : null}
        <form class="choice" method="post" action={agentRequestPath(props.uid)}>
          <button class="button" type="submit" name="decision" value="allow">
            {allow[language]}
          </button>
          <button class="button" type="submit" name="decision" value="refuse">
            {refuse[language]}
          </button>
        </form>
        <p class="hint">{agentRevocable[language]}</p>
      </section>
    </Layout>
  );
}
