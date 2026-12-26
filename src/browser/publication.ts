import { parseManifest } from "../domain/version.ts";
import {
  type Phase,
  type PublicationText,
  REFUSALS,
  type Refusal,
} from "./contract.ts";
import type { SiteFile } from "./site.ts";

// How a publication ended. failed is whatever went wrong that whoever
// publishes can only try again: no answer, or one that is not understood.
export type Outcome =
  | { readonly kind: "published" }
  | { readonly kind: "refused"; readonly why: Refusal }
  | { readonly kind: "cancelled" }
  | { readonly kind: "failed" };

// Where a publication is: the phase, and how much of it is done when it
// is made of steps.
export type Progress = {
  readonly phase: Phase;
  readonly done?: number;
  readonly total?: number;
};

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

function refusal(code: unknown): Outcome {
  const why = REFUSALS.find((one) => one === code);
  return why === undefined ? { kind: "failed" } : { kind: "refused", why };
}

// What ends a publication that cannot go on: an answer that is not
// understood, or a content that the storage did not take.
class Stopped extends Error {}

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
// rejects.
export async function publish(
  site: readonly SiteFile[],
  deps: {
    readonly fetch: typeof fetch;
    readonly versions: string;
    // Aborted to cancel: nothing more is read, asked or sent, but for a
    // publication already asked for, which goes to its end.
    readonly signal: AbortSignal;
    readonly tell: (progress: Progress) => void;
  },
): Promise<Outcome> {
  const { signal, tell } = deps;
  const shape = parseManifest(
    site.map(({ path, bytes }) => ({
      path,
      hash: ANY_HASH,
      size: bytes.size,
    })),
  );
  if (!shape.ok) return refusal(shape.error);

  // What the API answers to the files sent at an address. until, once
  // aborted, has the answer given up.
  async function ask(
    address: string,
    files: unknown,
    until: AbortSignal | null,
  ) {
    const response = await deps.fetch(address, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files }),
      signal: until,
    });
    return { status: response.status, body: await response.json() };
  }

  try {
    let read = 0;
    tell({ phase: "reading", done: read, total: site.length });
    const contents = await inBatches(site, async ({ path, bytes }) => {
      signal.throwIfAborted();
      const digest = await crypto.subtle.digest(
        "SHA-256",
        await bytes.arrayBuffer(),
      );
      read += 1;
      tell({ phase: "reading", done: read, total: site.length });
      return { path, hash: new Uint8Array(digest).toHex(), bytes };
    });
    const files = contents.map(({ path, hash, bytes }) => ({
      path,
      hash,
      size: bytes.size,
    }));
    const held = new Map<unknown, Blob>(
      contents.map(({ hash, bytes }) => [hash, bytes]),
    );
    for (let round = 0; round < ROUNDS; round += 1) {
      const prepared = await ask(`${deps.versions}/prepare`, files, signal);
      if (prepared.status !== 200) {
        const { code } = fields(prepared.body);
        return refusal(code);
      }
      const missing = uploadsIn(prepared.body);
      let sent = 0;
      tell({ phase: "sending", done: sent, total: missing.length });
      await inBatches(missing, async (upload) => {
        const bytes = held.get(upload.hash);
        if (bytes === undefined) throw new Stopped();
        // Without the session: the address alone lets the content in.
        const answer = await deps.fetch(upload.url, {
          method: upload.method,
          headers: upload.headers,
          body: bytes,
          credentials: "omit",
          signal,
        });
        // 412: a content is there already, which the storage keeps. The
        // publication tells whether it is the one.
        if (!answer.ok && answer.status !== 412) throw new Stopped();
        sent += 1;
        tell({ phase: "sending", done: sent, total: missing.length });
      });
      signal.throwIfAborted();
      tell({ phase: "publishing" });
      // Not given up once sent: cancelled, it would be said to have
      // published nothing whatever the application did.
      const published = await ask(deps.versions, files, null);
      if (published.status === 200) return { kind: "published" };
      const { code } = fields(published.body);
      if (code !== "files-missing") return refusal(code);
    }
    return { kind: "failed" };
  } catch {
    return { kind: signal.aborted ? "cancelled" : "failed" };
  }
}
