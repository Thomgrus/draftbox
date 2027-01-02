import type { Email } from "../../../../domain/email.ts";
import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import type { JustDone } from "../just-done.ts";
import {
  accessOf,
  allSpaces,
  anyoneCanOpen,
  errorIn,
  type Message,
  noSpaceViewers,
  opensSomeStill,
  removeFromSpace,
  seesSpace,
  seesSpaceNoMore,
  sharedPrototypes,
  spaceViewers,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import {
  HOME,
  prototypePath,
  spaceAccessPath,
  spaceAccessRemovalPath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { Heading, type Refused, SpaceTabs } from "./parts.tsx";
import {
  AccessDone,
  AccessProblem,
  type AccessRefusal,
  Address,
  GiveAccess,
  Viewers,
} from "./sharing.tsx";

// Some prototypes of a space, as a sentence of language lists things, each a
// link to its page.
function Linked(props: {
  readonly language: Language;
  readonly space: Space;
  readonly prototypes: readonly Prototype[];
}) {
  const { language, space, prototypes } = props;
  const rest = prototypes.values();
  return (
    <>
      {new Intl.ListFormat(language)
        .formatToParts(prototypes.map(({ label }) => label))
        .map(({ type, value }) => {
          const prototype = type === "element" ? rest.next().value : undefined;
          return prototype === undefined ? (
            value
          ) : (
            // Whatever direction its characters ask for stays in it.
            <bdi>
              <a href={prototypePath(space.slug, prototype.id)}>{value}</a>
            </bdi>
          );
        })}
    </>
  );
}

// What the owner of a space finds at the address of its access: who views
// the whole space, how to take that back and how to let someone in, and who
// can open one prototype of it, which the page of the prototype changes.
export function AccessPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly viewers: readonly Email[];
  // Its prototypes that are public.
  readonly openToAnyone: readonly Prototype[];
  readonly shares: readonly {
    readonly prototype: Prototype;
    readonly viewers: readonly Email[];
  }[];
  // Where the space is, for whoever is let in.
  readonly address: string;
  readonly refused: Refused<AccessRefusal> | undefined;
  readonly done: JustDone | undefined;
}) {
  const { frame, space, viewers, openToAnyone, shares, refused } = props;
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
        <AccessDone
          language={language}
          done={props.done}
          listed={viewers}
          otherwise={shares.flatMap((share) => share.viewers)}
          says={{
            given: seesSpace,
            takenBack: seesSpaceNoMore,
            keptOtherwise: opensSomeStill,
          }}
        >
          <Address address={props.address} />
        </AccessDone>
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
        <GiveAccess
          language={language}
          action={spaceAccessPath(space.slug)}
          refused={refused}
        />
      </section>
      {openToAnyone.length + shares.length === 0 ? null : (
        <section>
          <h2>{say(sharedPrototypes)}</h2>
          {openToAnyone.length === 0 ? null : (
            <p>
              {say(anyoneCanOpen)}{" "}
              <Linked
                language={language}
                space={space}
                prototypes={openToAnyone}
              />
              .
            </p>
          )}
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
    </Layout>
  );
}
