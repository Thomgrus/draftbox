import type { AgentGrant } from "../../../../domain/agent-grant.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  agentUnnamed,
  alreadyPublicTitle,
  backToPrivate,
  cancel,
  keepPublic,
  type Message,
  makePublic,
  makePublicOpens,
  makePublicTitle,
  publicLinkPassedOn,
  publicNextVersions,
  publicPublishers,
  publicPublishersRevoke,
  publicSearchEngines,
  publicSeenStays,
  publicSince,
  verbatim,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import {
  AGENTS,
  prototypePath,
  prototypePublicPath,
  prototypePublicRemovalPath,
} from "../routes.ts";
import { ClientAddress } from "./client.tsx";
import { type Frame, Layout } from "./layout.tsx";
import { Answers, dayOf, Heading } from "./parts.tsx";
import { Address } from "./sharing.tsx";

// The applications that can publish versions for the owner, and so make what
// they publish public.
function Publishers(props: {
  readonly language: Language;
  readonly publishers: readonly AgentGrant[];
}) {
  const { language, publishers } = props;
  if (publishers.length === 0) return null;
  return (
    <>
      {" "}
      {publicPublishers[language]}
      <ul>
        {publishers.map(({ client, name }) => (
          <li>
            {name === undefined ? (
              <span class="unnamed">{agentUnnamed[language]}</span>
            ) : (
              // Whatever direction its characters ask for stays in it.
              <bdi>{name}</bdi>
            )}{" "}
            <span class="hint">
              <ClientAddress describedAt={new URL(client)} />
            </span>
          </li>
        ))}
      </ul>
      <a href={AGENTS}>{publicPublishersRevoke[language]}</a>
    </>
  );
}

// The question before a prototype of a space is opened to anyone who has its
// address. Of one that is open so already, since when, and the way back.
export function PublicLinkPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly prototype: Prototype;
  // Where the site of the prototype is.
  readonly site: string;
  readonly publishers: readonly AgentGrant[];
}) {
  const { frame, space, prototype, site } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const { id, label, openTo } = prototype;
  const page = prototypePath(space.slug, id);
  const already = openTo.kind === "anyone";
  const title = (already ? alreadyPublicTitle : makePublicTitle)(label);
  return (
    <Layout frame={frame} title={title}>
      <Heading
        language={language}
        back={{ href: page, text: verbatim(label) }}
        title={say(title)}
      />
      <p>
        {say(
          already
            ? publicSince(dayOf(openTo.since, language))
            : makePublicOpens,
        )}
      </p>
      <Address address={site} />
      <ul class="points">
        <li>{say(publicLinkPassedOn)}</li>
        <li>
          {say(publicNextVersions)}
          <Publishers language={language} publishers={props.publishers} />
        </li>
        <li>{say(publicSeenStays)}</li>
        <li>{say(publicSearchEngines)}</li>
      </ul>
      <Answers
        action={(already ? prototypePublicRemovalPath : prototypePublicPath)(
          space.slug,
          id,
        )}
        otherwise={
          <a class="button" href={page}>
            {say(already ? keepPublic : cancel)}
          </a>
        }
        main={
          <button class="button main" type="submit">
            {say(already ? backToPrivate : makePublic)}
          </button>
        }
      />
    </Layout>
  );
}
