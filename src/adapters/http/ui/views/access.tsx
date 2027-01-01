import type { Email } from "../../../../domain/email.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  accessOf,
  allSpaces,
  errorIn,
  giveAccessTitle,
  type Message,
  noSpaceViewers,
  passSpaceOn,
  removeFromSpace,
  sharedPrototypes,
  spaceViewers,
} from "../messages.ts";
import {
  HOME,
  prototypePath,
  spaceAccessPath,
  spaceAccessRemovalPath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { Heading, type Refused, SpaceTabs } from "./parts.tsx";
import {
  AccessProblem,
  type AccessRefusal,
  GiveAccess,
  Viewers,
} from "./sharing.tsx";

// What the owner of a space finds at the address of its access: who views
// the whole space, how to take that back and how to let someone in, and
// who was shared one prototype of it, which the page of the prototype
// changes.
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
        back={{ href: HOME, text: allSpaces }}
        title={space.name}
      />
      <SpaceTabs language={language} space={space.slug} current="access" />
      <section>
        <h2>{say(spaceViewers)}</h2>
        {viewers.length === 0 ? (
          <p class="none">{say(noSpaceViewers)}</p>
        ) : (
          <Viewers
            language={language}
            removal={spaceAccessRemovalPath(space.slug)}
            viewers={viewers}
            named={removeFromSpace}
          />
        )}
      </section>
      {shares.length === 0 ? null : (
        <section>
          <h2>{say(sharedPrototypes)}</h2>
          {shares.map(({ prototype, viewers: shared }) => (
            <>
              <h3>
                <a href={prototypePath(space.slug, prototype.id)}>
                  {prototype.label}
                </a>
              </h3>
              <ul class="list">
                {shared.map((email) => (
                  <li>
                    <span>{email}</span>
                  </li>
                ))}
              </ul>
            </>
          ))}
        </section>
      )}
      <GiveAccess
        language={language}
        title={giveAccessTitle}
        action={spaceAccessPath(space.slug)}
        hint={passSpaceOn}
        refused={refused}
      />
    </Layout>
  );
}
