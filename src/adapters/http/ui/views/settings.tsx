import { LIMITS } from "../../../../domain/limits.ts";
import type { Space } from "../../../../domain/space.ts";
import { showsSomething } from "../../../../domain/text.ts";
import {
  allSpaces,
  deleteSpace,
  errorIn,
  invalidSpaceName,
  type Message,
  missingSpaceName,
  renameSpace,
  settingsOf,
  spaceName,
} from "../messages.ts";
import { HOME, spaceDeletionPath, spaceSettingsPath } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";
import {
  FieldForm,
  Heading,
  RefusalSummary,
  type Refused,
  SpaceTabs,
} from "./parts.tsx";

// Why a space was not renamed, for its owner.
export type RenameRefusal = "invalid-space-name";

const REFUSALS = {
  "invalid-space-name": invalidSpaceName(LIMITS.spaceNameLength),
} satisfies Record<RenameRefusal, Message>;

// What the owner of a space finds at the address of its settings: its
// name, to change, and the way to delete it.
export function SettingsPage(props: {
  readonly frame: Frame;
  readonly space: Space;
  readonly refused: Refused<RenameRefusal> | undefined;
}) {
  const { frame, space, refused } = props;
  const { language } = frame;
  const title = settingsOf(space.name);
  return (
    <Layout
      frame={frame}
      title={refused === undefined ? title : errorIn(title)}
    >
      {refused === undefined ? null : (
        <RefusalSummary
          language={language}
          field="name"
          message={
            showsSomething(refused.sent)
              ? REFUSALS[refused.why]
              : missingSpaceName
          }
        />
      )}
      <Heading
        language={language}
        back={{ href: HOME, text: allSpaces }}
        title={space.name}
      />
      <SpaceTabs language={language} space={space.slug} current="settings" />
      <FieldForm
        language={language}
        action={spaceSettingsPath(space.slug)}
        field="name"
        label={spaceName}
        type="text"
        longest={LIMITS.spaceNameLength}
        button={renameSpace}
        held={space.name}
        refused={refused && { sent: refused.sent, invalid: true }}
      />
      <p class="end">
        <a class="danger" href={spaceDeletionPath(space.slug)}>
          {deleteSpace[language]}
        </a>
      </p>
    </Layout>
  );
}
