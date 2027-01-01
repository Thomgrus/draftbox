// The form that publishes a version on the page of a prototype: what it
// does of the folder someone chose, and what it shows meanwhile. It knows
// the page by the little it uses of it, which main.ts takes from the
// document.
import {
  latestAnchor,
  type PublicationText,
  VERSIONS_ANCHOR,
} from "./contract.ts";
import { type Progress, publish, textOf } from "./publication.ts";
import { siteIn } from "./site.ts";

// Shown unless it has the attribute hidden.
type Shown = { toggleAttribute(name: "hidden", has: boolean): void };
type Button = Shown & { focus(): void };
type Line = { textContent: string | null };
type Leaving = { preventDefault(): void };

// What the form uses of the page, each part the least of what a browser
// calls by that name. Place is what the focus may be on.
export type Page<Place> = {
  readonly folder: {
    disabled: boolean;
    readonly files: Iterable<
      Blob & { readonly webkitRelativePath: string }
    > | null;
    setAttribute(name: string, value: string): void;
    removeAttribute(name: string): void;
  };
  readonly send: Button;
  readonly cancel: Button;
  readonly bar: Shown & {
    max: number;
    value: number;
    removeAttribute(name: string): void;
  };
  readonly status: Line;
  readonly problem: Line;
  // Holds each text under data-<key>, in the language of the page.
  readonly form: {
    getAttribute(name: string): string | null;
    contains(place: Place): boolean;
  };
  readonly document: {
    readonly activeElement: Place | null;
    readonly body: Place;
  };
  readonly location: {
    readonly href: string;
    replace(address: string): void;
    reload(): void;
  };
  readonly window: {
    addEventListener(
      type: "beforeunload",
      listener: (event: Leaving) => void,
    ): void;
    removeEventListener(
      type: "beforeunload",
      listener: (event: Leaving) => void,
    ): void;
    setTimeout(handler: () => void, timeout: number): number;
    clearTimeout(id: number): void;
  };
  readonly fetch: typeof fetch;
  // The address of the versions of the prototype in the API, and the path
  // of its page.
  readonly versions: string;
  readonly path: string;
  // The number of the latest version the page knows of, 0 with none.
  readonly latest: number;
};

// Whether a browser has what publishing takes beyond running the script:
// a field that gives a folder, hashes, and what the rules of a path are
// told with. Without them, the page goes on saying what publishing needs.
export function canPublish(browser: {
  readonly folder: object;
  readonly subtle: unknown;
  readonly text: object;
}): boolean {
  return (
    "webkitdirectory" in browser.folder &&
    browser.subtle !== undefined &&
    "isWellFormed" in browser.text
  );
}

// Puts the form in the state it starts from, whatever a browser brought
// back of an earlier one when the page is read again, and tells what
// each thing someone does with it does: sending it, cancelling, choosing
// another folder.
export function publishingForm<Place>(page: Page<Place>) {
  const { folder, send, cancel, bar, status, problem, form } = page;
  const say = (text: PublicationText) => form.getAttribute(`data-${text}`);
  let running: AbortController | undefined;

  function show(progress: Progress): void {
    status.textContent = say(progress.phase);
    if ("total" in progress) {
      bar.max = Math.max(progress.total, 1);
      bar.value = progress.done;
    } else {
      // Under way, with no end in sight.
      bar.removeAttribute("value");
    }
  }

  // While a publication runs, the only thing to do is to cancel it.
  function between(now: boolean): void {
    folder.disabled = now;
    send.toggleAttribute("hidden", now);
    cancel.toggleAttribute("hidden", !now);
    bar.toggleAttribute("hidden", !now);
  }

  // The button that comes is where the focus goes, unless someone has
  // gone on to another part of the page meanwhile: a button that goes
  // would leave the focus nowhere.
  function busy(now: boolean): void {
    const at = page.document.activeElement;
    const elsewhere =
      at !== null && at !== page.document.body && !form.contains(at);
    between(now);
    if (!elsewhere) (now ? cancel : send).focus();
  }

  // What was said of a folder says nothing of the next.
  function forget(): void {
    status.textContent = "";
    problem.textContent = "";
    folder.removeAttribute("aria-invalid");
  }

  function refuse(text: PublicationText): void {
    problem.textContent = say(text);
    folder.setAttribute("aria-invalid", "true");
  }

  // The list of the versions comes from the application: the page is got
  // again, at what tells how the publication ended. An address that
  // differs by its fragment alone is the same page, which a browser does
  // not get again by itself: it is then read again, as it was got.
  // Anywhere else, the page answered a form, and reading it again would
  // send the form again. Both addresses are spelled as the browser spells them
  // to tell whether it gets a page.
  function leave(anchor: string): void {
    const { location } = page;
    const there = new URL(`${page.path}#${anchor}`, location.href);
    const here = new URL(location.href);
    location.replace(there.href);
    there.hash = "";
    here.hash = "";
    if (there.href === here.href) location.reload();
  }

  const warn = (event: Leaving) => event.preventDefault();

  function wait(milliseconds: number, given: AbortSignal | null) {
    const { window } = page;
    return new Promise<void>((resolve, reject) => {
      given?.throwIfAborted();
      const timer = window.setTimeout(resolve, milliseconds);
      given?.addEventListener("abort", () => {
        window.clearTimeout(timer);
        reject(given.reason);
      });
    });
  }

  async function submit(): Promise<void> {
    if (running !== undefined) return;
    forget();
    const site = siteIn(
      [...(folder.files ?? [])].map((file) => ({
        path: file.webkitRelativePath,
        bytes: file,
      })),
    );
    if (site === undefined) return refuse("no-folder");
    running = new AbortController();
    busy(true);
    page.window.addEventListener("beforeunload", warn);
    const outcome = await publish(site, {
      fetch: page.fetch,
      versions: page.versions,
      signal: running.signal,
      tell: show,
      wait,
    });
    page.window.removeEventListener("beforeunload", warn);
    const changed =
      outcome.kind === "published" && outcome.number > page.latest;
    if (changed || outcome.kind === "unknown") {
      // Still running: nothing is to be sent while the page leaves. Of
      // a publication nothing is known of, the list will tell.
      status.textContent = say(outcome.kind);
      return leave(changed ? latestAnchor(outcome.number) : VERSIONS_ANCHOR);
    }
    running = undefined;
    busy(false);
    status.textContent = "";
    // What is wrong with the folder is said of its field, and what is not
    // wrong, or was chosen, is not said as a problem.
    if (outcome.kind === "refused" || outcome.kind === "unreadable") {
      refuse(textOf(outcome));
    } else if (outcome.kind === "published") {
      status.textContent = say("unchanged");
    } else if (outcome.kind === "cancelled") {
      status.textContent = say("cancelled");
    } else {
      problem.textContent = say(textOf(outcome));
    }
  }

  between(false);
  return { submit, cancel: () => running?.abort(), forget };
}
