import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  cancel,
  deletePrototype,
  deletePrototypeTitle,
  deleteSpace,
  deleteSpaceTitle,
  deletionIsFinal,
  deletionLoses,
  type Message,
  settingsTitle,
  spaceDeletionLocks,
  spaceDeletionLoses,
  verbatim,
} from "../messages.ts";
import {
  prototypeDeletionPath,
  prototypePath,
  spaceDeletionPath,
  spaceSettingsPath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import { Heading } from "./parts.tsx";

// What the owner of a space finds before it, or a prototype of it, is
// deleted for good: the question, what goes with it, the button that
// deletes it and the way back.
function Deletion(props: {
  readonly frame: Frame;
  readonly title: Message;
  readonly back: { readonly href: string; readonly text: Message };
  readonly loses: readonly Message[];
  // Where the form that deletes is sent.
  readonly action: string;
  readonly button: Message;
}) {
  const { frame, title, back } = props;
  const { language } = frame;
  return (
    <Layout frame={frame} title={title}>
      <Heading language={language} back={back} title={title[language]} />
      {props.loses.map((lost) => (
        <p>{lost[language]}</p>
      ))}
      <p>
        <strong>{deletionIsFinal[language]}</strong>
      </p>
      <form class="choice" method="post" action={props.action}>
        <button class="button danger" type="submit">
          {props.button[language]}
        </button>
        <a class="button" href={back.href}>
          {cancel[language]}
        </a>
      </form>
    </Layout>
  );
}

// The question before a prototype of a space is deleted.
export function PrototypeDeletionPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly prototype: Prototype;
  // Where the site of the prototype is.
  readonly site: string;
}) {
  const { space, prototype } = props;
  return (
    <Deletion
      frame={props.frame}
      title={deletePrototypeTitle(prototype.label)}
      back={{
        href: prototypePath(space.slug, prototype.id),
        text: verbatim(prototype.label),
      }}
      loses={[deletionLoses(props.site)]}
      action={prototypeDeletionPath(space.slug, prototype.id)}
      button={deletePrototype}
    />
  );
}

// The question before a space is deleted, with the prototypes it holds.
export function SpaceDeletionPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  // How many prototypes go with the space.
  readonly prototypes: number;
}) {
  const { space } = props;
  return (
    <Deletion
      frame={props.frame}
      title={deleteSpaceTitle(space.name)}
      back={{ href: spaceSettingsPath(space.slug), text: settingsTitle }}
      loses={[spaceDeletionLoses(props.prototypes), spaceDeletionLocks]}
      action={spaceDeletionPath(space.slug)}
      button={deleteSpace}
    />
  );
}
