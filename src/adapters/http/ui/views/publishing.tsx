// The form that publishes a version of a prototype from a folder of the
// browser's machine. The script of src/browser turns it on and runs it;
// everything it says is written here.
import type { PublicationText } from "../../../../browser/contract.ts";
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
  versionTooLarge,
  waitingForRemoval,
} from "../messages.ts";
import { assetPath, versionsApiPath } from "../routes.ts";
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
}) {
  const { language, version } = props.frame;
  const say = (message: Message) => message[language];
  const fileSize = limitOf(LIMITS.fileSize, language);
  const versionSize = limitOf(LIMITS.versionSize, language);
  const told = Object.fromEntries(
    Object.entries(texts(fileSize, versionSize)).map(([name, text]) => [
      `data-${name}`,
      say(text),
    ]),
  );
  return (
    <section id="publish">
      <h2>{say(publishTitle)}</h2>
      <p class="needs-script">{say(publishingNeeds)}</p>
      <form
        class="publish"
        hidden
        data-versions={versionsApiPath(props.prototype)}
        data-page={props.page}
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
      <script type="module" src={assetPath(version, "browser/main.js")} />
    </section>
  );
}
