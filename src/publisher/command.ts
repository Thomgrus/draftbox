import type { Refusal } from "../browser/contract.ts";
import { type Outcome, publish } from "../browser/publication.ts";
import { LIMITS } from "../domain/limits.ts";
import { TICKET_VARIABLE } from "./contract.ts";
import { siteAt } from "./folder.ts";

// How a run ends: the status of the process, and what it says.
type Ending = { readonly status: number; readonly text: string };

// Whoever runs it goes by the status: the files are to change, another
// ticket is needed, or running it again may do. 1 is also what Node ends
// with when it fails by itself.
const PUBLISHED = 0;
const AGAIN = 1;
const MISUSED = 2;
const FILES = 3;
const TICKET = 4;
const UNKNOWN = 5;

const MEBIBYTE = 1024 * 1024;

const ENDINGS: Record<Exclude<Outcome["kind"], "refused">, Ending> = {
  published: {
    status: PUBLISHED,
    text: "Published: the address of the prototype now shows these files.",
  },
  cancelled: {
    status: AGAIN,
    text: "Nothing was published: this was stopped before.",
  },
  unreadable: {
    status: AGAIN,
    text:
      "Nothing was published: a file could not be read, or changed " +
      "meanwhile. Run this again once nothing writes to the folder.",
  },
  unsent: {
    status: AGAIN,
    text:
      "Nothing was published: the storage of draftbox did not take a file. " +
      "Run this again in a minute and, if this comes back, tell the person: " +
      "this machine may not reach that storage.",
  },
  removing: {
    status: AGAIN,
    text:
      "Nothing was published: draftbox is still removing an old copy of one " +
      "of these files. Run this again in a minute.",
  },
  failed: {
    status: AGAIN,
    text:
      "Nothing was published: draftbox did not answer, or not as expected. " +
      "Run this again in a minute and, if this comes back, tell the person.",
  },
  unknown: {
    status: UNKNOWN,
    text:
      "draftbox did not say whether it published these files. Look at the " +
      "latest version with view_prototype before running this again.",
  },
};

const REFUSED: Record<Refusal, Ending> = {
  "too-many-files": {
    status: FILES,
    text:
      `Nothing was published: the folder has more than ` +
      `${LIMITS.filesPerVersion} files, the most that a version has, or too ` +
      "many folders and links to go through. Give the folder of the built " +
      "site, not the one of its sources.",
  },
  "file-too-large": {
    status: FILES,
    text:
      `Nothing was published: a file is over ${LIMITS.fileSize / MEBIBYTE} ` +
      "MiB, the most that one takes. Make it smaller or leave it out.",
  },
  "version-too-large": {
    status: FILES,
    text:
      "Nothing was published: the files take more than " +
      `${LIMITS.versionSize / MEBIBYTE} MiB together, the most that a ` +
      "version takes. Make them smaller or leave some out.",
  },
  "invalid-prototype-file-path": {
    status: FILES,
    text:
      "Nothing was published: the path of a file has a backslash, ?, #, % or " +
      `a control character, or over ${LIMITS.prototypeFilePathLength} ` +
      "characters. Rename it, and what links to it.",
  },
  "duplicate-file-path": {
    status: FILES,
    text:
      "Nothing was published: two files have the same name but for how its " +
      "accents are encoded, and one address. Rename one of them.",
  },
  "missing-entry-page": {
    status: FILES,
    text:
      "Nothing was published: the folder has no index.html, the page that " +
      "the address of the prototype shows. Give the folder that holds it.",
  },
  "prototype-not-found": {
    status: TICKET,
    text:
      "Nothing was published: the person does not own this prototype any " +
      "more. Look for it with view_space.",
  },
  unauthenticated: {
    status: TICKET,
    text:
      "Nothing was published: the ticket is over, or the prototype or what " +
      "the person allowed is gone. Ask for another with publish_folder.",
  },
};

// How many of the names that were left out are said.
const NAMED = 10;

// The name that a system or Node gives to what went wrong. The rest of the
// error is not told: it may spell an address that lets files in.
function codeOf(error: unknown): string | undefined {
  const { code, cause } = Object(error);
  if (typeof code === "string") return code;
  return cause === undefined ? undefined : codeOf(cause);
}

const TOO_OFTEN = 429;

// How long an answer that refuses a request for coming too often says to
// wait, in milliseconds. undefined of any other, of one that does not say,
// and of a wait that would outlast the ticket.
function waitIn({ status, headers }: Response): number | undefined {
  const wait = Number(headers.get("retry-after")) * 1000;
  return status === TOO_OFTEN && wait > 0 && wait < LIMITS.publishingTicketAge
    ? wait
    : undefined;
}

// Publishes a folder of this machine with a ticket, as the arguments and
// the ticket of a command tell, and resolves to how that ended. Never
// rejects.
export async function command(deps: {
  // The address of the versions to publish to, then the folder.
  readonly args: readonly string[];
  readonly ticket: string | undefined;
  readonly fetch: typeof fetch;
  // Aborted to stop before anything is published.
  readonly signal: AbortSignal;
  readonly wait: (
    milliseconds: number,
    given: AbortSignal | null,
  ) => Promise<unknown>;
}): Promise<{ readonly status: number; readonly said: readonly string[] }> {
  const [versions, folder, ...others] = deps.args;
  if (!versions || !folder || others.length > 0 || !deps.ticket) {
    return {
      status: MISUSED,
      said: [
        "Nothing was published. This takes the address that publish_folder " +
          "gave, then the folder to publish, in quotes when its path has a " +
          `space, and the ticket in ${TICKET_VARIABLE}.`,
      ],
    };
  }
  let read: Awaited<ReturnType<typeof siteAt>>;
  try {
    read = await siteAt(folder);
  } catch (error) {
    return {
      status: MISUSED,
      said: [
        `Nothing was published: ${folder} is no folder that can be read ` +
          `whole (${codeOf(error)}).`,
      ],
    };
  }

  if (!read.ok) {
    const { status, text } = REFUSED[read.error];
    return { status, said: [text] };
  }
  const { site, left } = read.value;

  // Why the last request that got no answer got none.
  let silence: string | undefined;
  const ask: typeof fetch = (...asked) =>
    deps.fetch(...asked).catch((error: unknown) => {
      silence = codeOf(error) ?? silence;
      throw error;
    });
  // Whether the application refused a call for coming too often, and again
  // once it had waited for as long as it was told.
  let hurried = false;
  const ended = await publish(site, {
    async fetch(address, init) {
      const answer = await ask(address, init);
      const wait = waitIn(answer);
      if (wait === undefined) return answer;
      try {
        // A publication has no signal, since one under way is not given up.
        // One that was refused stored nothing: this gives up its wait.
        await deps.wait(wait, init.signal ?? deps.signal);
      } catch {
        return answer;
      }
      const again = await ask(address, init);
      hurried ||= again.status === TOO_OFTEN && address.startsWith(versions);
      return again;
    },
    versions,
    headers: { authorization: `Bearer ${deps.ticket}` },
    signal: deps.signal,
    tell: () => {},
    wait: deps.wait,
  });
  const outcome: Outcome =
    ended.kind === "failed" && deps.signal.aborted
      ? { kind: "cancelled" }
      : ended;
  const { status, text } =
    outcome.kind === "refused" ? REFUSED[outcome.why] : ENDINGS[outcome.kind];
  const said = [text];
  if (status !== PUBLISHED && silence !== undefined) {
    said.push(
      `A request got no answer: ${silence}. Behind a proxy, or with a ` +
        "certificate that only the system knows, a recent Node needs " +
        "NODE_USE_ENV_PROXY=1 or NODE_USE_SYSTEM_CA=1.",
    );
  }
  if (hurried) {
    said.push(
      "A request was refused for coming too often, even once it had waited: " +
        "all that this application does for this person counts together.",
    );
  }
  if (left.length > 0) {
    said.push(
      `Left out, as hidden or as links that lead out of the folder: ` +
        `${left.slice(0, NAMED).join(", ")} (${left.length} in all).`,
    );
  }
  return { status, said };
}
