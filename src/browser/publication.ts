import { parseManifest } from "../domain/version.ts";
import {
  FILES_MISSING,
  type Phase,
  type PublicationText,
  REFUSALS,
  REMOVING,
  type Refusal,
  TURNED_DOWN,
} from "./contract.ts";
import type { SiteFile } from "./site.ts";

// How a publication ended. unreadable: a file of the site could not be read.
// unsent: the storage did not take a content, gave no answer about one, or
// was busy with one each time and did not have it after. removing: the
// application was still removing a content the version needs when asked for
// the last time. unknown: the application was asked to publish and did not
// say whether it did, so the version may be published or not. failed is
// whatever else went wrong that whoever publishes can only try again. But for
// published and unknown, nothing is published.
export type Outcome =
  // number is that of the version the files are, which was there already
  // when the latest version had these very files.
  | { readonly kind: "published"; readonly number: number }
  | { readonly kind: "refused"; readonly why: Refusal }
  | { readonly kind: "cancelled" }
  | { readonly kind: "unreadable" }
  | { readonly kind: "unsent" }
  | { readonly kind: "unknown" }
  | { readonly kind: "removing" }
  | { readonly kind: "failed" };

// Where a publication is: the phase, and how much of it is done when it
// is made of steps.
export type Progress =
  | { readonly phase: Phase }
  | { readonly phase: Phase; readonly done: number; readonly total: number };

// How many files are read, or contents sent, at once.
const AT_ONCE = 4;

// How many times the application is asked what is missing. It may say that
// a content is there and find it gone when the version is published: it
// is then asked again, and the content sent. Three times in a row is no
// such chance.
const ROUNDS = 3;

// A hash that every content could have: the rules of a manifest are the
// same whatever its hashes are, as long as they are spelled as hashes.
const ANY_HASH = "0".repeat(64);

// The text that tells of an outcome.
export function textOf(outcome: Outcome): PublicationText {
  return outcome.kind === "refused" ? outcome.why : outcome.kind;
}

// How long the application is left, each time in turn, before it is asked
// to publish again when it did not say whether it did, in milliseconds:
// asked three times. Asking again publishes nothing twice as long as no
// one else published meanwhile, as the files the latest version already
// has make no new version. If someone did, these files become the latest
// version once more, as they would had the other come first.
const WAITS_FOR_AN_ANSWER = [1000, 3000];

// How long it is left, each time in turn, while it is removing a content
// the version needs, before it is asked again which are missing: a
// quarter of a minute in all for one publication. A sweep whose removal
// goes well may be done by then; one whose removal failed holds the
// content until another sweep takes it over, the removal time later at
// the soonest.
const WAITS_FOR_A_REMOVAL = [1000, 2000, 4000, 8000];

// How long another request on a content that was sent is left to end before
// the application is asked again which are missing, in milliseconds.
const WAIT_FOR_ANOTHER_REQUEST = 2000;

// The refusal that a code of the API tells of, if it is one.
function refusalIn(code: unknown): Outcome | undefined {
  const why = REFUSALS.find((one) => one === code);
  return why && { kind: "refused", why };
}

// How a publication ends on what the application answers when asked
// which contents are missing, and does not tell: nothing is published.
function unprepared(code: unknown): Outcome {
  if (code === REMOVING) return { kind: "removing" };
  return refusalIn(code) ?? { kind: "failed" };
}

// What an answer to a publication says: that the version is published,
// that contents are missing, or how the publication ends with nothing
// published. undefined when it does not say whether it is.
function said(answer: {
  readonly status: number;
  readonly body: unknown;
}): Outcome | typeof FILES_MISSING | undefined {
  const { code, number } = fields(answer.body);
  if (answer.status === 200) {
    return typeof number === "number"
      ? { kind: "published", number }
      : undefined;
  }
  if (code === FILES_MISSING) return FILES_MISSING;
  if (TURNED_DOWN.some((one) => one === code)) return { kind: "failed" };
  return refusalIn(code);
}

// What ends a publication that cannot go on: an answer that is not
// understood, or none to a publication asked for the last time.
class Stopped extends Error {}

// What ends a publication whose content the storage did not take.
class Unsent extends Error {}

// What ends a publication one of whose files could not be read.
class Unreadable extends Error {}

// A hash as the API spells one, in lowercase hexadecimal.
function hex(digest: ArrayBuffer): string {
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// What was answered, as something to read fields of: what has none has
// none.
function fields(answered: unknown): Readonly<Record<string, unknown>> {
  return Object(answered);
}

// A content to send and where, as the API tells it.
function uploadIn(told: unknown) {
  const { hash, upload } = fields(told);
  const { url, method, headers } = fields(upload);
  if (typeof url !== "string" || typeof method !== "string") {
    throw new Stopped();
  }
  return {
    hash,
    url,
    method,
    headers: Object.entries(fields(headers)).map(
      ([name, value]): [string, string] => [name, String(value)],
    ),
  };
}

// The contents the API says are missing. An answer that lists none says
// that none is: publishing tells whether that is so.
function uploadsIn(body: unknown) {
  const { missing } = fields(body);
  return Object.values(fields(missing)).map(uploadIn);
}

// The answers of work on each item, in order, a few at a time.
async function inBatches<T, A>(
  items: readonly T[],
  work: (item: T) => Promise<A>,
): Promise<readonly A[]> {
  if (items.length === 0) return [];
  const first = await Promise.all(items.slice(0, AT_ONCE).map(work));
  return [...first, ...(await inBatches(items.slice(AT_ONCE), work))];
}

// Publishes a site as the next version of a prototype, through the API of
// the application at versions, the address of the versions of the
// prototype: reads each file to tell its content, asks which contents are
// missing, sends each where the application says, and publishes. Refuses,
// before it reads anything, what the application would refuse. Never
// rejects. Once the application was asked to publish and did not say
// whether it did, it ends as published or as unknown, whatever comes
// after: nothing else is known. Once it has ended, it tells nothing more,
// and gives up what it was still reading or sending.
export async function publish(
  site: readonly SiteFile[],
  deps: {
    readonly fetch: (address: string, init: RequestInit) => Promise<Response>;
    readonly versions: string;
    // What tells the application who asks, when the browser does not by
    // itself. The storage is sent none of it.
    readonly headers?: Readonly<Record<string, string>>;
    // Aborted to cancel: nothing more is read, asked or sent, but for a
    // publication already asked for, which goes to its end.
    readonly signal: AbortSignal;
    readonly tell: (progress: Progress) => void;
    // Resolves that many milliseconds later. Once given is aborted,
    // rejects.
    readonly wait: (
      milliseconds: number,
      given: AbortSignal | null,
    ) => Promise<unknown>;
  },
): Promise<Outcome> {
  // Aborted when the publication is cancelled, and when it ends.
  const ending = new AbortController();
  const until = ending.signal;
  deps.signal.addEventListener("abort", () => ending.abort());
  if (deps.signal.aborted) ending.abort();
  const tell = (progress: Progress) => {
    if (!until.aborted) deps.tell(progress);
  };
  // What the API answers to the files sent at an address. given, once
  // aborted, has the answer given up.
  async function ask(
    address: string,
    files: unknown,
    given: AbortSignal | null,
  ) {
    const response = await deps.fetch(address, {
      method: "POST",
      headers: { ...deps.headers, "content-type": "application/json" },
      body: JSON.stringify({ files }),
      signal: given,
    });
    return { status: response.status, body: await response.json() };
  }

  // Whether the application was asked to publish and did not say whether
  // it did.
  let unanswered = false;
  // The waits that are left for a removal.
  let patience: readonly number[] = WAITS_FOR_A_REMOVAL;

  // What the application answers when asked which contents are missing,
  // asked again after a wait for as long as it is removing one and
  // patience lasts.
  async function prepared(files: unknown) {
    const answer = await ask(`${deps.versions}/prepare`, files, until);
    const [wait, ...longer] = patience;
    const { code } = fields(answer.body);
    if (code !== REMOVING || wait === undefined) return answer;
    patience = longer;
    tell({ phase: "waiting" });
    await deps.wait(wait, until);
    return prepared(files);
  }

  // What the application says of the publication it is asked for, asked
  // again after each of the waits for as long as it does not say whether
  // it published, and rejects when it never does. Never given up once
  // asked: cancelled, the publication would be said to have published
  // nothing whatever the application did.
  async function publication(
    files: unknown,
    waits: readonly number[],
  ): Promise<Outcome | typeof FILES_MISSING> {
    const heard = await ask(deps.versions, files, null).then(
      said,
      () => undefined,
    );
    if (heard !== undefined) return heard;
    unanswered = true;
    const [wait, ...longer] = waits;
    // Whichever way the publication ends from here, it ends as unknown.
    if (wait === undefined) throw new Stopped();
    await deps.wait(wait, null);
    return publication(files, longer);
  }

  async function run(): Promise<Outcome> {
    const shape = parseManifest(
      site.map(({ path, bytes }) => ({
        path,
        hash: ANY_HASH,
        size: bytes.size,
      })),
    );
    if (!shape.ok) return unprepared(shape.error);
    let read = 0;
    tell({ phase: "reading", done: read, total: site.length });
    const contents = await inBatches(site, async ({ path, bytes }) => {
      until.throwIfAborted();
      // A browser reads no file that changed since it was chosen.
      const content = await bytes.arrayBuffer().catch(() => {
        throw new Unreadable();
      });
      const digest = await crypto.subtle.digest("SHA-256", content);
      read += 1;
      tell({ phase: "reading", done: read, total: site.length });
      return { path, hash: hex(digest), bytes };
    });
    const files = contents.map(({ path, hash, bytes }) => ({
      path,
      hash,
      size: bytes.size,
    }));
    const held = new Map<unknown, Blob>(
      contents.map(({ hash, bytes }) => [hash, bytes]),
    );
    // Whether another request was on a content when it was last sent.
    let busy = false;
    for (let round = 0; round < ROUNDS; round += 1) {
      if (busy) await deps.wait(WAIT_FOR_ANOTHER_REQUEST, until);
      busy = false;
      const asked = await prepared(files);
      if (asked.status !== 200) {
        const { code } = fields(asked.body);
        return unprepared(code);
      }
      const missing = uploadsIn(asked.body);
      let sent = 0;
      tell({ phase: "sending", done: sent, total: missing.length });
      await inBatches(missing, async (upload) => {
        const bytes = held.get(upload.hash);
        if (bytes === undefined) throw new Stopped();
        // Without the session: the address alone lets the content in.
        const answer = await deps
          .fetch(upload.url, {
            method: upload.method,
            headers: upload.headers,
            body: bytes,
            credentials: "omit",
            signal: until,
          })
          .catch(async () => {
            // A file that changed since it was read cannot be read again,
            // and the request fails as one that the storage never answers.
            throw await bytes.arrayBuffer().then(
              () => new Unsent(),
              () => new Unreadable(),
            );
          });
        // 412: a content is there already, which the storage keeps. 409:
        // another request was sending or removing it. The publication tells
        // whether the right one is there.
        if (answer.status === 409) busy = true;
        else if (!answer.ok && answer.status !== 412) throw new Unsent();
        sent += 1;
        tell({ phase: "sending", done: sent, total: missing.length });
      });
      until.throwIfAborted();
      tell({ phase: "publishing" });
      const heard = await publication(files, WAITS_FOR_AN_ANSWER);
      if (heard !== FILES_MISSING) return heard;
    }
    return { kind: busy ? "unsent" : "failed" };
  }

  const ended = await run()
    .catch((error): Outcome => {
      if (deps.signal.aborted) return { kind: "cancelled" };
      if (error instanceof Unreadable) return { kind: "unreadable" };
      return { kind: error instanceof Unsent ? "unsent" : "failed" };
    })
    // The first content that is not taken ends the publication while
    // the others of its batch are on their way.
    .finally(() => ending.abort());
  return unanswered && ended.kind !== "published" ? { kind: "unknown" } : ended;
}
