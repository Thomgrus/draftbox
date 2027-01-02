import type { ProposalNumber } from "../../../../domain/access-proposal.ts";
import type { ClientId, ClientName } from "../../../../domain/agent.ts";
import type { Email } from "../../../../domain/email.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import {
  agentDescribedAt,
  giveAccess,
  type Message,
  proposalCheck,
  proposalCheckDetail,
  proposalDomain,
  proposalEnds,
  proposalFirstAtDomain,
  proposalFirstAtDomainDetail,
  proposalHasAccessTitle,
  proposalOpens,
  proposalOpensAlready,
  proposalOpensNoMore,
  proposalOwnAddressTitle,
  proposalOwned,
  proposalTitle,
  refuse,
  seePrototype,
} from "../messages.ts";
import { proposalPath, prototypePath } from "../routes.ts";
import { CallsItself, ClientAddress } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";
import { Answers, fromNow } from "./parts.tsx";

// An address as its two halves, the second from its @.
function halves(email: Email) {
  const at = email.lastIndexOf("@");
  return { name: email.slice(0, at), domain: email.slice(at + 1) };
}

// An address to be read letter by letter, where its domain stands out: what
// comes before the @ may look like another. The line may break after the @,
// which then says that more follows.
function Whom({ email }: { readonly email: Email }) {
  const { name, domain } = halves(email);
  return (
    <p class="whom">
      {name}@<wbr />
      <strong>{domain}</strong>
    </p>
  );
}

// Where there is nothing to answer: why, and the way to the prototype.
const SETTLED = {
  "own-address": { title: proposalOwnAddressTitle, opens: proposalOwned },
  "has-access": {
    title: proposalHasAccessTitle,
    opens: proposalOpensAlready,
  },
} as const;

// What an agent proposes, as the page that asks shows it.
type Proposed = {
  readonly prototype: Prototype;
  readonly email: Email;
  // What proposed it, and what that calls itself.
  readonly client: ClientId;
  readonly name: ClientName | undefined;
  // In milliseconds.
  readonly ago: number;
  readonly left: number;
  readonly asked:
    | { readonly kind: keyof typeof SETTLED }
    | { readonly kind: "to-answer"; readonly firstAtDomain: boolean };
};

// The question put to the owner of a prototype when an agent of theirs
// proposes to let someone open it: who, first and large, as the one thing an
// agent could have changed on the way, then to what, who proposes it as far
// as it can be known, and the two answers, neither made to look like the one
// to give. Nothing that an application chose stands in a sentence of the page.
export function ProposalPage(props: {
  readonly frame: Frame;
  readonly number: ProposalNumber;
  readonly proposal: Proposed;
}) {
  const { frame, proposal } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const { asked, email, prototype } = proposal;
  const page = prototypePath(prototype.spaceId, prototype.id);
  if (asked.kind !== "to-answer") {
    const { title, opens } = SETTLED[asked.kind];
    return (
      <Layout frame={frame} title={title}>
        <section class="asked">
          <h1>{say(title)}</h1>
          <Whom email={email} />
          <dl class="facts">
            <dt>{say(opens)}</dt>
            <dd>
              <bdi>{prototype.label}</bdi>
            </dd>
          </dl>
          <p class="choice">
            <a class="button main" href={page}>
              {say(seePrototype)}
            </a>
          </p>
        </section>
      </Layout>
    );
  }
  return (
    <Layout frame={frame} title={proposalTitle}>
      <section class="asked">
        <h1>{say(proposalTitle)}</h1>
        <Whom email={email} />
        {asked.firstAtDomain ? (
          <p class="notice">
            <strong>{say(proposalFirstAtDomain(halves(email).domain))}</strong>
            {say(proposalFirstAtDomainDetail)}
          </p>
        ) : (
          <p>
            {say(proposalDomain)} <strong>{halves(email).domain}</strong>.
          </p>
        )}
        <dl class="facts">
          <dt>{say(proposalOpens)}</dt>
          <dd>
            <bdi>
              <a href={page}>{prototype.label}</a>
            </bdi>
            <small>{say(proposalOpensNoMore)}</small>
          </dd>
        </dl>
        <p class="notice">
          <strong>{say(proposalCheck)}</strong>
          {say(proposalCheckDetail(fromNow(-proposal.ago, language)))}
        </p>
        <dl class="facts">
          <CallsItself language={language} name={proposal.name} />
          <dt>{say(agentDescribedAt)}</dt>
          <dd>
            <ClientAddress describedAt={new URL(proposal.client)} />
          </dd>
        </dl>
        <Answers
          action={proposalPath(props.number)}
          otherwise={
            <button class="button" type="submit" name="decision" value="refuse">
              {say(refuse)}
            </button>
          }
          main={
            <button class="button" type="submit" name="decision" value="allow">
              {say(giveAccess)}
            </button>
          }
        />
        <p class="hint">
          {say(proposalEnds(fromNow(proposal.left, language)))}
        </p>
      </section>
    </Layout>
  );
}
