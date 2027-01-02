import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { ListedSpace } from "../../../../domain/listed-space.ts";
import { showsSomething } from "../../../../domain/text.ts";
import {
  allSpaces,
  askWhoSentTheLink,
  createSpace,
  createSpaceTitle,
  emptySpace,
  errorIn,
  invalidSpaceName,
  type Message,
  missingSpaceName,
  mySpaces,
  noSpaces,
  nothingShared,
  prototypeCount,
  prototypesUnpublished,
  publicCount,
  sharedWithMe,
  spaceName,
  spaceNotCreated,
  spacesTitle,
  tooManySpaces,
} from "../messages.ts";
import { HOME, NEW_SPACE, previewPath, spacePath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  Heading,
  isPictured,
  Listing,
  RefusalSummary,
  type Refused,
} from "./parts.tsx";

// Why a space was not created, for someone who may create spaces.
export type SpaceRefusal =
  "invalid-space-name" | "too-many-spaces" | "slug-taken";

const REFUSALS = {
  "invalid-space-name": invalidSpaceName(LIMITS.spaceNameLength),
  "too-many-spaces": tooManySpaces(LIMITS.spacesPerOwner),
  "slug-taken": spaceNotCreated,
} satisfies Record<SpaceRefusal, Message>;

// The spaces that someone owns. To have none is told only to who may create
// one.
export type OwnedSpaces =
  | { readonly mayCreate: true; readonly spaces: readonly ListedSpace[] }
  | {
      readonly mayCreate: false;
      readonly spaces: readonly [ListedSpace, ...ListedSpace[]];
    };

function holdsOf({ holds }: ListedSpace): Message {
  if (holds === undefined) return emptySpace;
  return holds.published === undefined
    ? prototypesUnpublished(holds.prototypes)
    : prototypeCount(holds.prototypes);
}

const itemOf = (listed: ListedSpace, publicLinks: boolean) => {
  const { slug, name } = listed.space;
  const published = listed.holds?.published;
  const madePublic = publicLinks ? (listed.holds?.madePublic ?? 0) : 0;
  return {
    href: spacePath(slug),
    name,
    open: madePublic === 0 ? undefined : publicCount(madePublic),
    holds: holdsOf(listed),
    published: published && {
      last: published.last,
      pictures: published.pictured.map((id) => previewPath(slug, id)),
    },
  };
};

// What someone who is signed in finds at the address of the application:
// the spaces they own, those shared with them, and the way to create one
// when they may.
export function Spaces(props: {
  readonly frame: Frame;
  readonly actor: Email;
  // Undefined for who owns none and may not create any.
  readonly owned: OwnedSpaces | undefined;
  // Those of others that they were let into.
  readonly shared: readonly ListedSpace[];
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { frame, owned, publicLinks } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const itemsOf = (spaces: readonly ListedSpace[]) =>
    spaces.map((space) => itemOf(space, publicLinks));
  const own = itemsOf(owned?.spaces ?? []);
  const shared = itemsOf(props.shared);
  const as = isPictured([...own, ...shared]) ? "cards" : "rows";
  return (
    <Layout frame={frame} title={spacesTitle}>
      <Heading
        language={language}
        title={say(spacesTitle)}
        action={
          owned?.mayCreate ? (
            <a class="button main" href={NEW_SPACE}>
              {say(createSpaceTitle)}
            </a>
          ) : null
        }
      />
      {owned === undefined ? null : (
        <section>
          {/* Alone, it says to the eye what the title does. */}
          <h2 class={shared.length === 0 ? "unseen" : undefined}>
            {say(mySpaces)}
          </h2>
          {own.length === 0 ? (
            <p class="none">{say(noSpaces)}</p>
          ) : (
            <Listing language={language} items={own} as={as} />
          )}
        </section>
      )}
      {shared.length === 0 ? null : (
        <section>
          <h2>{say(sharedWithMe)}</h2>
          <Listing language={language} items={shared} as={as} />
        </section>
      )}
      {owned === undefined && shared.length === 0 ? (
        <section>
          <p>{say(nothingShared(props.actor))}</p>
          <p>{say(askWhoSentTheLink)}</p>
        </section>
      ) : null}
    </Layout>
  );
}

// The page that creates a space, for who may, and what just kept it from
// doing so, if anything did.
export function NewSpacePage(props: {
  readonly frame: Frame;
  readonly refused: Refused<SpaceRefusal> | undefined;
}) {
  const { frame, refused } = props;
  const { language } = frame;
  const invalid = refused?.why === "invalid-space-name";
  return (
    <Layout
      frame={frame}
      title={
        refused === undefined ? createSpaceTitle : errorIn(createSpaceTitle)
      }
    >
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="name"
          message={
            invalid && !showsSomething(refused.sent)
              ? missingSpaceName
              : REFUSALS[refused.why]
          }
        />
      )}
      <Heading
        language={language}
        back={{ href: HOME, text: allSpaces }}
        title={createSpaceTitle[language]}
      />
      <FieldForm
        language={language}
        action={NEW_SPACE}
        field="name"
        label={spaceName}
        type="text"
        longest={LIMITS.spaceNameLength}
        button={createSpace}
        refused={refused && { sent: refused.sent, invalid }}
      />
    </Layout>
  );
}
