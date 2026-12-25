import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  accessOf,
  allSpaces,
  emailAddress,
  errorIn,
  giveAccess,
  giveAccessTitle,
  invalidEmail,
  type Message,
  noSpaceViewers,
  ownAddress,
  remove,
  removeFromPrototype,
  removeFromSpace,
  sharedPrototypes,
  spaceViewers,
  tooManyGrants,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { HOME, spaceAccessPath, spaceAccessRemovalPath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  RefusalSummary,
  type Refused,
  SpaceTabs,
} from "./parts.tsx";

// Why someone was not let into a space, for its owner.
export type AccessRefusal = "invalid-email" | "own-address" | "too-many-grants";

const REFUSALS = {
  "invalid-email": invalidEmail,
  "own-address": ownAddress,
  "too-many-grants": tooManyGrants(LIMITS.grantsPerSpace),
} satisfies Record<AccessRefusal, Message>;

// Some people who were let in, each with the button that takes that back:
// what they were let into is the whole space, unless prototype tells one.
function Viewers(props: {
  readonly language: Language;
  readonly removal: string;
  readonly viewers: readonly Email[];
  readonly prototype?: Prototype;
}) {
  const { language, prototype } = props;
  return (
    <ul class="list">
      {props.viewers.map((email) => (
        <li>
          <span>{email}</span>
          <form method="post" action={props.removal}>
            <input type="hidden" name="email" value={email} />
            {prototype === undefined ? null : (
              <input type="hidden" name="prototype" value={prototype.id} />
            )}
            <button
              type="submit"
              aria-label={
                (prototype === undefined
                  ? removeFromSpace(email)
                  : removeFromPrototype(email, prototype.label))[language]
              }
            >
              {remove[language]}
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}

// What the owner of a space finds at the address of its access: who views
// the whole space, who was shared one prototype of it, how to take each
// back, and how to let someone into the whole space.
export function AccessPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly viewers: readonly Email[];
  readonly shares: readonly {
    readonly prototype: Prototype;
    readonly viewers: readonly Email[];
  }[];
  readonly refused: Refused<AccessRefusal> | undefined;
}) {
  const { frame, space, viewers, shares, refused } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const title = accessOf(space.name);
  const removal = spaceAccessRemovalPath(space.slug);
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? title : errorIn(title)}
    >
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="email"
          message={REFUSALS[refused.why]}
        />
      )}
      <a class="back" href={HOME}>
        {say(allSpaces)}
      </a>
      <h1>{space.name}</h1>
      <SpaceTabs language={language} space={space.slug} current="access" />
      <section>
        <h2>{say(spaceViewers)}</h2>
        {viewers.length === 0 ? (
          <p class="none">{say(noSpaceViewers)}</p>
        ) : (
          <Viewers language={language} removal={removal} viewers={viewers} />
        )}
      </section>
      {shares.length === 0 ? null : (
        <section>
          <h2>{say(sharedPrototypes)}</h2>
          {shares.map((share) => (
            <>
              <h3>{share.prototype.label}</h3>
              <Viewers
                language={language}
                removal={removal}
                viewers={share.viewers}
                prototype={share.prototype}
              />
            </>
          ))}
        </section>
      )}
      <FieldForm
        language={language}
        title={giveAccessTitle}
        action={spaceAccessPath(space.slug)}
        field="email"
        label={emailAddress}
        type="email"
        longest={LIMITS.emailLength}
        button={giveAccess}
        refused={
          refused && {
            sent: refused.sent,
            invalid: refused.why !== "too-many-grants",
          }
        }
      />
    </Layout>
  );
}
