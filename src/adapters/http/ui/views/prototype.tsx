import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import type { VersionSummary } from "../../../../domain/version.ts";
import {
  backTo,
  deletePrototype,
  errorIn,
  giveAccessToPrototypeTitle,
  latestVersions,
  type Message,
  manageAccess,
  noPrototypeViewers,
  noVersions,
  openPrototype,
  passPrototypeOn,
  prototypeAddress,
  prototypeViewers,
  removeFromPrototype,
  spaceViewersSeeIt,
  verbatim,
  versionFiles,
  versionNumber,
  versionPublished,
  versionSize,
  versionsTitle,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import {
  prototypeAccessPath,
  prototypeAccessRemovalPath,
  prototypeDeletionPath,
  spaceAccessPath,
  spacePath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { dayOf, type Refused } from "./parts.tsx";
import {
  AccessProblem,
  type AccessRefusal,
  GiveAccess,
  Viewers,
} from "./sharing.tsx";

// The units a size of a thousand bytes or more is told in, the largest
// first.
const LARGE_UNITS = [
  { unit: "megabyte", bytes: 1_000_000 },
  { unit: "kilobyte", bytes: 1_000 },
] as const;

// A number of bytes, in the largest unit it makes one of, as language
// writes it. Cut, not rounded: just under a megabyte reads 999 kB, never
// 1,000 kB.
function sizeOf(bytes: number, language: Language) {
  const large = LARGE_UNITS.find((one) => bytes >= one.bytes);
  const format = (unit: string, unitDisplay: "short" | "long") =>
    new Intl.NumberFormat(language, {
      style: "unit",
      unit,
      unitDisplay,
      maximumSignificantDigits: 3,
      roundingMode: "trunc",
    });
  // The short name of a byte is the word itself, without the plural: the
  // long name has it.
  return large === undefined
    ? format("byte", "long").format(bytes)
    : format(large.unit, "short").format(bytes / large.bytes);
}

// What the owner of a space finds at the address of one of its prototypes:
// where its site is, its versions, who it is shared with on its own, how to
// change that, and the way to delete it.
export function PrototypePage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly prototype: Prototype;
  // Who it is shared with on its own.
  readonly viewers: readonly Email[];
  // Its latest versions, the newest first.
  readonly versions: readonly VersionSummary[];
  // Where its site is.
  readonly site: string;
  readonly refused: Refused<AccessRefusal> | undefined;
}) {
  const { frame, space, prototype, viewers, versions, site, refused } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const title = verbatim(`${prototype.label} · ${space.name}`);
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? title : errorIn(title)}
    >
      {refused === undefined ? null : (
        <AccessProblem language={language} why={refused.why} />
      )}
      <a class="back" href={spacePath(space.slug)}>
        {say(backTo(space.name))}
      </a>
      <h1>{prototype.label}</h1>
      <section>
        <h2>{say(prototypeAddress)}</h2>
        <p>
          <code class="address">{site}</code>
        </p>
        <a class="button" href={site}>
          {say(openPrototype)}
        </a>
      </section>
      <section>
        <h2>{say(versionsTitle)}</h2>
        {versions.length === 0 ? (
          <p class="none">{say(noVersions)}</p>
        ) : (
          <>
            <table class="versions">
              <thead>
                <tr>
                  <th scope="col">{say(versionNumber)}</th>
                  <th scope="col">{say(versionPublished)}</th>
                  <th scope="col">{say(versionFiles)}</th>
                  <th scope="col">{say(versionSize)}</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((version) => (
                  <tr>
                    <th scope="row">{version.number}</th>
                    <td>
                      <time datetime={version.createdAt.toISOString()}>
                        {dayOf(version.createdAt, language)}
                      </time>
                    </td>
                    <td>{version.files}</td>
                    <td>{sizeOf(version.size, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {versions.length === LIMITS.versionsPerPrototype ? (
              <p class="none">
                {say(latestVersions(LIMITS.versionsPerPrototype))}
              </p>
            ) : null}
          </>
        )}
      </section>
      <section>
        <h2>{say(prototypeViewers)}</h2>
        {viewers.length === 0 ? (
          <p class="none">{say(noPrototypeViewers)}</p>
        ) : (
          <Viewers
            language={language}
            removal={prototypeAccessRemovalPath(space.slug, prototype.id)}
            viewers={viewers}
            named={(email) => removeFromPrototype(email, prototype.label)}
          />
        )}
        <p>
          {say(spaceViewersSeeIt)}{" "}
          <a href={spaceAccessPath(space.slug)}>{say(manageAccess)}</a>
        </p>
      </section>
      <GiveAccess
        language={language}
        title={giveAccessToPrototypeTitle}
        action={prototypeAccessPath(space.slug, prototype.id)}
        hint={passPrototypeOn}
        refused={refused}
      />
      <section>
        <h2>{say(deletePrototype)}</h2>
        <a
          class="button danger"
          href={prototypeDeletionPath(space.slug, prototype.id)}
        >
          {say(deletePrototype)}
        </a>
      </section>
    </Layout>
  );
}
