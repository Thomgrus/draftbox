import { LIMITS } from "../../../../domain/limits.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  createdOn,
  createSpace,
  createSpaceTitle,
  errorIn,
  invalidSpaceName,
  type Message,
  mySpaces,
  noSpaces,
  problemTitle,
  sharedWithMe,
  spaceName,
  spaceNotCreated,
  spacesTitle,
  tooManySpaces,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { SPACES } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// Why a space was not created, for someone who may create spaces.
export type Refusal = "invalid-space-name" | "too-many-spaces" | "slug-taken";

const REFUSALS = {
  "invalid-space-name": invalidSpaceName(LIMITS.spaceNameLength),
  "too-many-spaces": tooManySpaces(LIMITS.spacesPerOwner),
  "slug-taken": spaceNotCreated,
} satisfies Record<Refusal, Message>;

// The day of a date, as language writes it. The same day wherever the page
// is read: the one it is at the meridian of Greenwich.
function dayOf(date: Date, language: Language) {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

// Some spaces, each with its name and the day it was created.
function SpaceList(props: {
  readonly spaces: readonly Space[];
  readonly language: Language;
}) {
  return (
    <ul class="list">
      {props.spaces.map((space) => (
        <li>
          <strong>{space.name}</strong>
          <time datetime={space.createdAt.toISOString()}>
            {createdOn(dayOf(space.createdAt, props.language))[props.language]}
          </time>
        </li>
      ))}
    </ul>
  );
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
  // A creation that was just refused: the name it was sent, and why.
  readonly refused:
    | { readonly name: string; readonly why: Refusal }
    | undefined;
}) {
  const { frame, spaces, refused } = props;
  const say = (message: Message) => message[frame.language];
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? spacesTitle : errorIn(spacesTitle)}
    >
      {refused === undefined ? null : (
        <section
          class="problem"
          aria-labelledby="problem"
          tabIndex={-1}
          // The page answers a form just sent, and with no script nothing
          // else moves the focus to what is wrong. Spelled in camel case for
          // Biome to see it, and empty for the markup to be valid.
          // biome-ignore lint/a11y/noAutofocus: the answer to a form just sent
          autoFocus=""
        >
          <h2 id="problem">{say(problemTitle)}</h2>
          <a id="refusal" href="#name">
            {say(REFUSALS[refused.why])}
          </a>
        </section>
      )}
      <h1>{say(spacesTitle)}</h1>
      <section>
        <h2>{say(mySpaces)}</h2>
        {spaces.length === 0 ? (
          <p class="none">{say(noSpaces)}</p>
        ) : (
          <SpaceList spaces={spaces} language={frame.language} />
        )}
      </section>
      {props.shared.length === 0 ? null : (
        <section>
          <h2>{say(sharedWithMe)}</h2>
          <SpaceList spaces={props.shared} language={frame.language} />
        </section>
      )}
      {props.mayCreate ? (
        <section>
          <h2>{say(createSpaceTitle)}</h2>
          <form class="field" method="post" action={SPACES}>
            <label htmlFor="name">{say(spaceName)}</label>
            <input
              id="name"
              name="name"
              type="text"
              required
              maxlength={LIMITS.spaceNameLength}
              autocomplete="off"
              value={refused?.name}
              aria-invalid={
                refused?.why === "invalid-space-name" ? "true" : undefined
              }
              aria-describedby={refused === undefined ? undefined : "refusal"}
            />
            <button class="button main" type="submit">
              {say(createSpace)}
            </button>
          </form>
        </section>
      ) : null}
    </Layout>
  );
}
