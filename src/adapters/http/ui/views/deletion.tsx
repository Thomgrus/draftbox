import type { Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  backToSpace,
  deletePrototype,
  deletePrototypeTitle,
  deletionIsFinal,
  deletionLoses,
  keepPrototype,
} from "../messages.ts";
import { prototypeDeletionPath, spacePath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// What the owner of a space finds before a prototype of it is deleted:
// what goes with it, the button that deletes it and the way back.
export function DeletionPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly prototype: Prototype;
  // Where the site of the prototype is.
  readonly site: string;
}) {
  const { frame, space, prototype } = props;
  const { language } = frame;
  const title = deletePrototypeTitle(prototype.label);
  const back = spacePath(space.slug);
  return (
    <Layout frame={frame} title={title}>
      <a class="back" href={back}>
        {backToSpace(space.name)[language]}
      </a>
      <h1>{title[language]}</h1>
      <p>{deletionLoses(props.site)[language]}</p>
      <p>
        <strong>{deletionIsFinal[language]}</strong>
      </p>
      <form
        class="choice"
        method="post"
        action={prototypeDeletionPath(space.slug, prototype.id)}
      >
        <button class="button danger" type="submit">
          {deletePrototype[language]}
        </button>
        <a class="button" href={back}>
          {keepPrototype[language]}
        </a>
      </form>
    </Layout>
  );
}
