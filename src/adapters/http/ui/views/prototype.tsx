import { VERSIONS_ANCHOR } from "../../../../browser/contract.ts";
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import { isPublic, type Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import type { VersionSummary } from "../../../../domain/version.ts";
import type { JustDone } from "../just-done.ts";
import {
  backToPrivate,
  canOpen,
  canOpenByLink,
  canOpenLater,
  canOpenNoMore,
  canOpenStill,
  deletePrototype,
  earlierVersions,
  errorIn,
  invitedAlone,
  type Message,
  manageAccess,
  noPrototypeViewers,
  noVersions,
  open,
  openPrototypeNamed,
  openToAnyone,
  prototypeAddress,
  prototypeViewers,
  publicSince,
  publicSwitchedOff,
  removeFromPrototype,
  spaceViewersSeeIt,
  verbatim,
  versionNumber,
  versionsKept,
  versionsTitle,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import {
  assetPath,
  prototypeAccessPath,
  prototypeAccessRemovalPath,
  prototypeDeletionPath,
  prototypePath,
  prototypePublicPath,
  prototypePublicRemovalPath,
  spaceAccessPath,
  spacePath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { dayOf, Heading, type Refused, sizeOf } from "./parts.tsx";
import { LatestOnline, PublishVersion } from "./publishing.tsx";
import {
  AccessDone,
  AccessProblem,
  type AccessRefusal,
  Address,
  CopyAddress,
  GiveAccess,
  Viewers,
} from "./sharing.tsx";

// How many of the latest versions are shown before someone asks for the
// others.
const SHOWN_VERSIONS = 3;

// Some versions of a prototype, a row each: its number, its day and its
// size.
function VersionRows(props: {
  readonly language: Language;
  readonly versions: readonly VersionSummary[];
}) {
  const { language } = props;
  return (
    <ul class="versions">
      {props.versions.map(({ number, createdAt, size }) => (
        <li>
          <strong>{versionNumber(number)[language]}</strong>
          <time datetime={createdAt.toISOString()}>
            {dayOf(createdAt, language)}
          </time>
          <span>{sizeOf(size, language)}</span>
        </li>
      ))}
    </ul>
  );
}

// The versions of a prototype that has some, the newest first: the latest
// few, and the others once they are asked for.
function Versions(props: {
  readonly language: Language;
  readonly versions: readonly VersionSummary[];
}) {
  const { language, versions } = props;
  const earlier = versions.slice(SHOWN_VERSIONS);
  return (
    <section id={VERSIONS_ANCHOR}>
      <h2>{versionsTitle[language]}</h2>
      <VersionRows
        language={language}
        versions={versions.slice(0, SHOWN_VERSIONS)}
      />
      {earlier.length === 0 ? null : (
        <details class="more">
          <summary>{earlierVersions(earlier.length)[language]}</summary>
          <VersionRows language={language} versions={earlier} />
          <p class="none">
            {versionsKept(LIMITS.versionsPerPrototype)[language]}
          </p>
        </details>
      )}
    </section>
  );
}

// What names, in an address, where the page tells whom the prototype opens
// to: where its owner comes back to once they changed it.
export const OPEN_TO_ANCHOR = "open-to";

// Whom a prototype opens to, in words, and the way to change that: to public
// through a page that asks first, back to private at once.
function OpensTo(props: {
  readonly language: Language;
  readonly space: Space;
  readonly prototype: Prototype;
  readonly publicLinks: boolean;
  // Whether anyone but the owner was let in.
  readonly shared: boolean;
}) {
  const { language, space, prototype, publicLinks } = props;
  const { openTo } = prototype;
  if (openTo.kind === "invited") {
    const alone = props.shared ? invitedAlone : noPrototypeViewers;
    return (
      <div class="opens" id={OPEN_TO_ANCHOR}>
        <p class="none">{alone[language]}</p>
        {publicLinks ? (
          <a href={prototypePublicPath(space.slug, prototype.id)}>
            {openToAnyone[language]}
          </a>
        ) : null}
      </div>
    );
  }
  const told = publicLinks ? publicSince : publicSwitchedOff;
  return (
    <div class="opens notice" id={OPEN_TO_ANCHOR}>
      <p>{told(dayOf(openTo.since, language))[language]}</p>
      <form
        method="post"
        action={prototypePublicRemovalPath(space.slug, prototype.id)}
      >
        <button type="submit">{backToPrivate[language]}</button>
      </form>
    </div>
  );
}

// What the owner of a space finds at the address of one of its prototypes:
// how to publish a version of it, where its site is, who can open it and how
// to change that, its versions, and the way to delete it. Until it has a
// version, publishing one is what the page is for.
export function PrototypePage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly prototype: Prototype;
  // Who it is shared with on its own.
  readonly viewers: readonly Email[];
  // Who views the whole space.
  readonly spaceViewers: readonly Email[];
  // Its latest versions, the newest first.
  readonly versions: readonly VersionSummary[];
  // Where its site is.
  readonly site: string;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
  readonly refused: Refused<AccessRefusal> | undefined;
  readonly done: JustDone | undefined;
}) {
  const { frame, space, prototype, viewers, spaceViewers } = props;
  const { versions, site, publicLinks, refused } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const title = verbatim(`${prototype.label} · ${space.name}`);
  const latest = versions[0]?.number;
  const publishing = (
    <PublishVersion
      frame={frame}
      prototype={prototype.id}
      page={prototypePath(space.slug, prototype.id)}
      latest={latest}
    />
  );
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? title : errorIn(title)}
    >
      {refused === undefined ? null : (
        <AccessProblem language={language} why={refused.why} />
      )}
      <Heading
        language={language}
        back={{ href: spacePath(space.slug), text: verbatim(space.name) }}
        title={prototype.label}
        action={latest === undefined ? null : publishing}
      />
      {latest === undefined ? (
        publishing
      ) : (
        <LatestOnline language={language} latest={latest} />
      )}
      <section>
        <h2>{say(prototypeAddress)}</h2>
        <Address address={site} />
        {latest === undefined ? <p class="none">{say(noVersions)}</p> : null}
        <CopyAddress language={language} address={site}>
          {latest === undefined ? null : (
            <a
              class="button"
              href={site}
              aria-label={say(openPrototypeNamed(prototype.label))}
            >
              {say(open)}
            </a>
          )}
        </CopyAddress>
      </section>
      <div class="beside">
        <section>
          <h2>{say(prototypeViewers)}</h2>
          <AccessDone
            language={language}
            done={props.done}
            listed={viewers}
            otherwise={spaceViewers}
            says={{
              given: latest === undefined ? canOpenLater : canOpen,
              takenBack: isPublic(prototype, publicLinks)
                ? canOpenByLink
                : canOpenNoMore,
              keptOtherwise: canOpenStill,
            }}
          >
            <Address address={site} />
            <CopyAddress language={language} address={site} />
          </AccessDone>
          <OpensTo
            language={language}
            space={space}
            prototype={prototype}
            publicLinks={publicLinks}
            shared={viewers.length + spaceViewers.length > 0}
          />
          {viewers.length === 0 ? null : (
            <Viewers
              language={language}
              removal={prototypeAccessRemovalPath(space.slug, prototype.id)}
              viewers={viewers}
              named={(email) => removeFromPrototype(email, prototype.label)}
            />
          )}
          <GiveAccess
            language={language}
            action={prototypeAccessPath(space.slug, prototype.id)}
            aside
            refused={refused}
          />
          {spaceViewers.length === 0 ? null : (
            <p class="none">
              {say(spaceViewersSeeIt(spaceViewers.length))}{" "}
              <a href={spaceAccessPath(space.slug)}>{say(manageAccess)}</a>
            </p>
          )}
        </section>
        {latest === undefined ? null : (
          <Versions language={language} versions={versions} />
        )}
      </div>
      <p class="end">
        <a
          class="danger"
          href={prototypeDeletionPath(space.slug, prototype.id)}
        >
          {say(deletePrototype)}
        </a>
      </p>
      <script type="module" src={assetPath(frame.version, "browser/main.js")} />
    </Layout>
  );
}
