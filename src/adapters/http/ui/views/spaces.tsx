import { LIMITS } from "../../../../domain/limits.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  createSpace,
  createSpaceTitle,
  errorIn,
  invalidSpaceName,
  type Message,
  mySpaces,
  noSpaces,
  sharedWithMe,
  spaceName,
  spaceNotCreated,
  spacesTitle,
  tooManySpaces,
} from "../messages.ts";
import { SPACES, spacePath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  Heading,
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

function linksTo(spaces: readonly Space[]) {
  return spaces.map(({ slug, name, createdAt }) => ({
    href: spacePath(slug),
    name,
    createdAt,
  }));
}

// What someone who is signed in finds at the address of the application:
// the spaces they own, those shared with them, and how to create one when
// they may.
export function Spaces(props: {
  readonly frame: Frame;
  readonly spaces: readonly Space[];
  // Those of others that they were let into.
  readonly shared: readonly Space[];
  readonly mayCreate: boolean;
  readonly refused: Refused<SpaceRefusal> | undefined;
}) {
  const { frame, spaces, refused } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? spacesTitle : errorIn(spacesTitle)}
    >
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="name"
          message={REFUSALS[refused.why]}
        />
      )}
      <Heading language={language} title={say(spacesTitle)} />
      <section>
        <h2>{say(mySpaces)}</h2>
        {spaces.length === 0 ? (
          <p class="none">{say(noSpaces)}</p>
        ) : (
          <Listing language={language} items={linksTo(spaces)} />
        )}
      </section>
      {props.shared.length === 0 ? null : (
        <section>
          <h2>{say(sharedWithMe)}</h2>
          <Listing language={language} items={linksTo(props.shared)} />
        </section>
      )}
      {props.mayCreate ? (
        <FieldForm
          language={language}
          title={createSpaceTitle}
          action={SPACES}
          field="name"
          label={spaceName}
          type="text"
          longest={LIMITS.spaceNameLength}
          button={createSpace}
          refused={
            refused && {
              sent: refused.sent,
              invalid: refused.why === "invalid-space-name",
            }
          }
        />
      ) : null}
    </Layout>
  );
}
