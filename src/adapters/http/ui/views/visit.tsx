import type { Child } from "hono/jsx";
import type { ProposalNumber } from "../../../../domain/access-proposal.ts";
import type { Email } from "../../../../domain/email.ts";
import type {
  PrototypeId,
  PrototypeLabel,
} from "../../../../domain/prototype.ts";
import {
  askWhichAddress,
  backHome,
  changeAccount,
  failedDetail,
  failedTitle,
  type Message,
  noSuchPageDetail,
  noSuchPagePublicDetail,
  noSuchPageTitle,
  nothingToOpenDetail,
  nothingToOpenTitle,
  notPublishedDetail,
  notPublishedPublicDetail,
  notPublishedTitle,
  openPrototype,
  proposalOverDetail,
  proposalOverTitle,
  seeMySpaces,
  signIn,
  signInToOpenDetail,
  signInToOpenTitle,
  tryAgain,
  unfinishedDetail,
  unfinishedTitle,
  yourAccount,
} from "../messages.ts";
import {
  changeAccountPath,
  HOME,
  proposalPath,
  signInPath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { Answers } from "./parts.tsx";

// The pages of someone who followed an address and did not get there: why,
// what to do next, and the way to the application. None goes on by itself,
// so that nothing goes round.
function Stopped(props: {
  readonly frame: Frame;
  readonly title: Message;
  readonly next: { readonly href: string; readonly text: Message };
  readonly children: Child;
}) {
  const { frame, next } = props;
  const { language } = frame;
  return (
    <Layout frame={frame} title={props.title}>
      <section class="hero">
        <h1>{props.title[language]}</h1>
        {props.children}
        <Answers
          otherwise={
            <a class="button" href={HOME}>
              {(frame.actor === undefined ? backHome : seeMySpaces)[language]}
            </a>
          }
          main={
            <a class="button main" href={next.href}>
              {next.text[language]}
            </a>
          }
        />
      </section>
    </Layout>
  );
}

// For someone who may not view what the address names, whether or not
// anything is there: the page cannot tell them which, as it is not told.
export function NothingToOpenPage(props: {
  readonly frame: Frame & { readonly actor: Email };
  readonly prototypeId: PrototypeId;
}) {
  const { frame } = props;
  const { language } = frame;
  return (
    <Stopped
      frame={frame}
      title={nothingToOpenTitle}
      next={{ href: changeAccountPath(props.prototypeId), text: changeAccount }}
    >
      <p>
        {yourAccount[language]} <strong>{frame.actor}</strong>.{" "}
        {nothingToOpenDetail[language]}
      </p>
      <p>{askWhichAddress[language]}</p>
    </Stopped>
  );
}

// For someone with nothing to answer where an agent is said to propose an
// access: it is over or answered, there never was any, or it is someone
// else's to answer. The page cannot tell them which, as it is not told.
export function ProposalOverPage(props: {
  readonly frame: Frame & { readonly actor: Email };
  readonly number: ProposalNumber;
}) {
  const { frame } = props;
  const { language } = frame;
  const here = proposalPath(props.number);
  return (
    <Stopped
      frame={frame}
      title={proposalOverTitle}
      next={{ href: signInPath(here, "chosen"), text: changeAccount }}
    >
      <p>
        {yourAccount[language]} <strong>{frame.actor}</strong>.{" "}
        {proposalOverDetail[language]}
      </p>
    </Stopped>
  );
}

// For someone who is not signed in. site is where the site of the prototype
// would be, which has them sign in.
export function SignInToOpenPage(props: {
  readonly frame: Frame;
  readonly site: string;
}) {
  const { frame } = props;
  return (
    <Stopped
      frame={frame}
      title={signInToOpenTitle}
      next={{ href: props.site, text: signIn }}
    >
      <p>{signInToOpenDetail[frame.language]}</p>
    </Stopped>
  );
}

// For someone who may view the prototype: it has no version yet, or none of
// the pages of its latest version is at the address they asked for.
export function NothingServedPage(props: {
  readonly frame: Frame;
  // Undefined for who was not invited, and opens it because it is public.
  readonly label: PrototypeLabel | undefined;
  readonly published: boolean;
  readonly site: string;
}) {
  const { frame, site, label } = props;
  const told = props.published
    ? {
        title: noSuchPageTitle,
        detail:
          label === undefined
            ? noSuchPagePublicDetail
            : noSuchPageDetail(label),
        text: openPrototype,
      }
    : {
        title: notPublishedTitle,
        detail:
          label === undefined
            ? notPublishedPublicDetail
            : notPublishedDetail(label),
        text: tryAgain,
      };
  return (
    <Stopped
      frame={frame}
      title={told.title}
      next={{ href: site, text: told.text }}
    >
      <p>{told.detail[frame.language]}</p>
    </Stopped>
  );
}

// For someone who did not get through signing in, or whom an error stopped.
// again is where they try again.
export function TryAgainPage(props: {
  readonly frame: Frame;
  readonly why: "unfinished" | "failed";
  readonly again: string;
}) {
  const { frame } = props;
  const [title, detail] =
    props.why === "failed"
      ? [failedTitle, failedDetail]
      : [unfinishedTitle, unfinishedDetail];
  return (
    <Stopped
      frame={frame}
      title={title}
      next={{ href: props.again, text: tryAgain }}
    >
      <p>{detail[frame.language]}</p>
    </Stopped>
  );
}
