import { LIMITS } from "../../../../domain/limits.ts";
import type { Prototype, PrototypeId } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import {
  addPrototype,
  addPrototypeTitle,
  allSpaces,
  errorIn,
  invalidPrototypeLabel,
  type Message,
  noPrototypes,
  open,
  openPrototypeNamed,
  prototypeLabel,
  prototypeNotAdded,
  prototypesTitle,
  tooManyPrototypes,
  verbatim,
} from "../messages.ts";
import { HOME, prototypePath, spacePrototypesPath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  Heading,
  Listing,
  RefusalSummary,
  type Refused,
  SpaceTabs,
} from "./parts.tsx";

// Why a prototype was not added, for the owner of the space.
export type PrototypeRefusal =
  "invalid-prototype-label" | "too-many-prototypes" | "prototype-id-taken";

const REFUSALS = {
  "invalid-prototype-label": invalidPrototypeLabel(LIMITS.prototypeLabelLength),
  "too-many-prototypes": tooManyPrototypes(LIMITS.prototypesPerSpace),
  "prototype-id-taken": prototypeNotAdded,
} satisfies Record<PrototypeRefusal, Message>;

// What someone finds at the address of a space: the prototypes of it they
// can view, each a link to its site. Its owner finds each a link to its
// own page instead, beside a link to its site, and a form that adds one.
export function SpacePage(props: {
  readonly frame: Frame;
  readonly space: Space;
  // Whether who reads the page owns the space.
  readonly owned: boolean;
  // Those of its prototypes they can view.
  readonly prototypes: readonly Prototype[];
  // Where the site of a prototype is.
  readonly site: (id: PrototypeId) => string;
  readonly refused: Refused<PrototypeRefusal> | undefined;
}) {
  const { frame, space, prototypes, refused } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const name = verbatim(space.name);
  return (
    <Layout frame={frame} title={refused === undefined ? name : errorIn(name)}>
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="label"
          message={REFUSALS[refused.why]}
        />
      )}
      <Heading
        language={language}
        back={{ href: HOME, text: allSpaces }}
        title={space.name}
      />
      {props.owned ? (
        <SpaceTabs
          language={language}
          space={space.slug}
          current="prototypes"
        />
      ) : null}
      <section>
        <h2>{say(prototypesTitle)}</h2>
        {prototypes.length === 0 ? (
          <p class="none">{say(noPrototypes)}</p>
        ) : (
          <Listing
            language={language}
            items={prototypes.map(({ id, label, createdAt }) =>
              props.owned
                ? {
                    href: prototypePath(space.slug, id),
                    name: label,
                    createdAt,
                    action: {
                      href: props.site(id),
                      text: open,
                      name: openPrototypeNamed(label),
                    },
                  }
                : { href: props.site(id), name: label, createdAt },
            )}
          />
        )}
      </section>
      {props.owned ? (
        <FieldForm
          language={language}
          title={addPrototypeTitle}
          action={spacePrototypesPath(space.slug)}
          field="label"
          label={prototypeLabel}
          type="text"
          longest={LIMITS.prototypeLabelLength}
          button={addPrototype}
          refused={
            refused && {
              sent: refused.sent,
              invalid: refused.why === "invalid-prototype-label",
            }
          }
        />
      ) : null}
    </Layout>
  );
}
