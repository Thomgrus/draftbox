import type { AgentScope, ClientName } from "../../../../domain/agent.ts";
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { Standing } from "../../../../domain/space.ts";
import {
  agentActsAs,
  agentAnswerGoesTo,
  agentDescribedAt,
  agentName,
  agentNameUnchecked,
  agentNoName,
  agentOnThisComputer,
  agentOnThisComputerDetail,
  agentRequestTitle,
  agentRevocable,
  agentWillDo,
  agentWillNotDo,
  allow,
  refuse,
} from "../messages.ts";
import { agentRequestPath } from "../routes.ts";
import { Can, Cannot, ClientAddress } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";
import { Answers } from "./parts.tsx";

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
  readonly standing: Standing;
  readonly request: AgentRequest;
  readonly redirect: AnswerGoes;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { frame, request, redirect } = props;
  const { language } = frame;
  const { name, describedAt } = request.client;
  return (
    <Layout frame={frame} title={agentRequestTitle}>
      <section class="asked">
        <h1>{agentRequestTitle[language]}</h1>
        <dl class="facts">
          <dt>{agentName[language]}</dt>
          {name === undefined ? (
            <dd class="unnamed">{agentNoName[language]}</dd>
          ) : (
            <dd>
              {/* Whatever direction its characters ask for stays in it. */}
              <bdi>{name}</bdi>
              <small>{agentNameUnchecked[language]}</small>
            </dd>
          )}
        </dl>
        <p>
          {agentActsAs[language]} <strong>{props.person}</strong>
        </p>
        <h2>{agentWillDo(LIMITS.agentGrantAge / DAY)[language]}</h2>
        <Can
          language={language}
          scopes={request.scopes}
          standing={props.standing}
        />
        <h2>{agentWillNotDo[language]}</h2>
        <Cannot language={language} publicLinks={props.publicLinks} />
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
        <Answers
          action={agentRequestPath(props.uid)}
          otherwise={
            <button class="button" type="submit" name="decision" value="refuse">
              {refuse[language]}
            </button>
          }
          main={
            <button class="button" type="submit" name="decision" value="allow">
              {allow[language]}
            </button>
          }
        />
        <p class="hint">{agentRevocable[language]}</p>
      </section>
    </Layout>
  );
}
