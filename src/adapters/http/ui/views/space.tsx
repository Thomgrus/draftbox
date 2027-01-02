import { LIMITS } from "../../../../domain/limits.ts";
import { isPublic, type Prototype } from "../../../../domain/prototype.ts";
import type { Space } from "../../../../domain/space.ts";
import { showsSomething } from "../../../../domain/text.ts";
import type { LatestVersion } from "../../../../domain/version.ts";
import {
  addPrototype,
  addPrototypeTitle,
  allSpaces,
  errorIn,
  invalidPrototypeLabel,
  type Message,
  missingPrototypeLabel,
  noPrototypes,
  nothingPublished,
  prototypeLabel,
  prototypeNotAdded,
  prototypesTitle,
  publicMark,
  tooManyPrototypes,
  verbatim,
  versionNumbered,
} from "../messages.ts";
import {
  HOME,
  newPrototypePath,
  previewPath,
  prototypePath,
  spacePath,
} from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  Heading,
  isPictured,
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
// can view, each a link to its site once something is published there. Its
// owner finds each a link to its own page instead, and the way to add one.
export function SpacePage(props: {
  readonly frame: Frame;
  readonly space: Space;
  // Whether who reads the page owns the space.
  readonly owned: boolean;
  // Those of its prototypes they can view. The address of a site comes with
  // the version that answers there: without one, there is none to link to.
  readonly prototypes: readonly (Prototype & {
    readonly latest: (LatestVersion & { readonly site: string }) | undefined;
  })[];
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { frame, space, owned, prototypes, publicLinks } = props;
  const { language } = frame;
  const say = (message: Message) => message[language];
  const items = prototypes.map(({ id, label, latest, openTo }) => ({
    href: owned ? prototypePath(space.slug, id) : latest?.site,
    name: label,
    // To those who were invited too: whoever opens its address without
    // signing in finds it out.
    open: isPublic({ openTo }, publicLinks) ? publicMark : undefined,
    holds:
      latest === undefined ? nothingPublished : versionNumbered(latest.number),
    published: latest && {
      last: latest.createdAt,
      pictures: latest.pictured ? [previewPath(space.slug, id)] : [],
    },
  }));
  return (
    <Layout frame={frame} title={verbatim(space.name)}>
      <Heading
        language={language}
        back={{ href: HOME, text: allSpaces }}
        title={space.name}
        action={
          owned ? (
            <a class="button main" href={newPrototypePath(space.slug)}>
              {say(addPrototypeTitle)}
            </a>
          ) : null
        }
      />
      {owned ? (
        <SpaceTabs
          language={language}
          space={space.slug}
          current="prototypes"
        />
      ) : null}
      <section>
        {/* To the eye, the tab says it already. */}
        <h2 class={owned ? "unseen" : undefined}>{say(prototypesTitle)}</h2>
        {prototypes.length === 0 ? (
          <p class="none">{say(noPrototypes)}</p>
        ) : (
          <Listing
            language={language}
            items={items}
            as={isPictured(items) ? "cards" : "rows"}
          />
        )}
      </section>
    </Layout>
  );
}

// The page that adds a prototype to a space, for its owner, and what just
// kept it from doing so, if anything did.
export function NewPrototypePage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly refused: Refused<PrototypeRefusal> | undefined;
}) {
  const { frame, space, refused } = props;
  const { language } = frame;
  const invalid = refused?.why === "invalid-prototype-label";
  return (
    <Layout
      frame={frame}
      title={
        refused === undefined ? addPrototypeTitle : errorIn(addPrototypeTitle)
      }
    >
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="label"
          message={
            invalid && !showsSomething(refused.sent)
              ? missingPrototypeLabel
              : REFUSALS[refused.why]
          }
        />
      )}
      <Heading
        language={language}
        back={{ href: spacePath(space.slug), text: verbatim(space.name) }}
        title={addPrototypeTitle[language]}
      />
      <FieldForm
        language={language}
        action={newPrototypePath(space.slug)}
        field="label"
        label={prototypeLabel}
        type="text"
        longest={LIMITS.prototypeLabelLength}
        button={addPrototype}
        refused={refused && { sent: refused.sent, invalid }}
      />
    </Layout>
  );
}
