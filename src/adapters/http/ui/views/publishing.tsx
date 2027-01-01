// The form that publishes a version of a prototype from a folder of the
// browser's machine. The script of src/browser turns it on and runs it;
// everything it says is written here.
import {
  latestAnchor,
  type PublicationText,
} from "../../../../browser/contract.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { PrototypeId } from "../../../../domain/prototype.ts";
import {
  cancel,
  duplicateFilePath,
  filesUnreadable,
  filesUnsent,
  fileTooLarge,
  invalidFilePath,
  type Message,
  missingEntryPage,
  noFolderGiven,
  nothingChanged,
  prototypeGone,
  publicationCancelled,
  publicationFailed,
  publicationProgress,
  publicationUnknown,
  publish,
  publishingNeeds,
  publishingVersion,
  publishTitle,
  readingFiles,
  removalUnderWay,
  sendingFiles,
  signedOut,
  siteFolder,
  siteFolderHint,
  tooManyFiles,
  versionIsPublished,
  versionOnline,
  versionTooLarge,
  waitingForRemoval,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { versionsApiPath } from "../routes.ts";
import type { Frame } from "./layout.tsx";
import { limitOf } from "./parts.tsx";

// What the script shows, each under the name the script knows it by.
// fileSize and versionSize are sizes that a file and a version may take,
// as the language of the page writes a size.
function texts(fileSize: string, versionSize: string) {
  return {
    reading: readingFiles,
    waiting: waitingForRemoval,
    sending: sendingFiles,
    publishing: publishingVersion,
    published: versionIsPublished,
    unchanged: nothingChanged,
    cancelled: publicationCancelled,
    unreadable: filesUnreadable,
    unsent: filesUnsent,
    unknown: publicationUnknown,
    removing: removalUnderWay,
    failed: publicationFailed,
    "no-folder": noFolderGiven,
    "too-many-files": tooManyFiles(LIMITS.filesPerVersion),
    "file-too-large": fileTooLarge(fileSize),
    "version-too-large": versionTooLarge(versionSize),
    "invalid-prototype-file-path": invalidFilePath(
      LIMITS.prototypeFilePathLength,
    ),
    "duplicate-file-path": duplicateFilePath,
    "missing-entry-page": missingEntryPage,
    "prototype-not-found": prototypeGone,
    unauthenticated: signedOut,
  } satisfies Record<PublicationText, Message>;
}

// Until the script turns the form on, the section says what publishing
// takes: with no script, or in a browser that cannot do it, nothing is
// there to press that does nothing.
export function PublishVersion(props: {
  readonly frame: Frame;
  readonly prototype: PrototypeId;
  // The path of the page the form is on.
  readonly page: string;
  // The number of its latest version, if it has one. The form is then
  // folded under its title, as the page is come to for more than it.
  readonly latest: number | undefined;
}) {
  const { language } = props.frame;
  const { latest } = props;
  const say = (message: Message) => message[language];
  const fileSize = limitOf(LIMITS.fileSize, language);
  const versionSize = limitOf(LIMITS.versionSize, language);
  const told = Object.fromEntries(
    Object.entries(texts(fileSize, versionSize)).map(([name, text]) => [
      `data-${name}`,
      say(text),
    ]),
  );
  const form = (
    <>
      <p class="needs-script">{say(publishingNeeds)}</p>
      <form
        class="publish"
        hidden
        data-versions={versionsApiPath(props.prototype)}
        data-page={props.page}
        data-latest={latest ?? 0}
        {...told}
      >
        <label htmlFor="site-folder">{say(siteFolder)}</label>
        <p class="hint" id="site-folder-hint">
          {say(siteFolderHint(LIMITS.filesPerVersion, fileSize, versionSize))}
        </p>
        <input
          id="site-folder"
          type="file"
          webkitdirectory=""
          multiple
          required
          aria-describedby="site-folder-hint publish-problem"
        />
        <button class="button main" type="submit">
          {say(publish)}
        </button>
        <button type="button" hidden>
          {say(cancel)}
        </button>
        <progress hidden aria-label={say(publicationProgress)} />
        <p role="status" />
        <p role="alert" id="publish-problem" />
      </form>
    </>
  );
  return latest === undefined ? (
    <section id="publish">
      <h2>{say(publishTitle)}</h2>
      {form}
    </section>
  ) : (
    <details class="folded" id="publish">
      <summary class="button main">{say(publishTitle)}</summary>
      {form}
    </details>
  );
}

// Says that the latest version is online, to whoever comes to the page by
// the address that names it, as the script does once it has published: it is
// so whoever sends someone there, and reading starts there. The address of
// any other version shows nothing of the kind.
export function LatestOnline(props: {
  readonly language: Language;
  readonly latest: number;
}) {
  return (
    <section
      class="done"
      id={latestAnchor(props.latest)}
      aria-labelledby="online"
      tabIndex={-1}
    >
      <p id="online">{versionOnline(props.latest)[props.language]}</p>
    </section>
  );
}
