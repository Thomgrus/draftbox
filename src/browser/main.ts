// What the page of a prototype runs in the browser: it turns the form that
// publishes a version on, and shows what a publication is doing. What a
// publication does is in publication.ts, and what the page says in the
// page itself.
import type { PublicationText } from "./contract.ts";
import { type Progress, publish, textOf } from "./publication.ts";
import { siteIn } from "./site.ts";

function part<Kind extends Element>(
  within: ParentNode,
  selector: string,
  kind: new () => Kind,
): Kind {
  const found = within.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
}

function start(section: Element): void {
  const form = part(section, "form", HTMLFormElement);
  const folder = part(form, "input[type=file]", HTMLInputElement);
  const send = part(form, "button[type=submit]", HTMLButtonElement);
  const cancel = part(form, "button[type=button]", HTMLButtonElement);
  const bar = part(form, "progress", HTMLProgressElement);
  const status = part(form, "[role=status]", HTMLElement);
  const problem = part(form, "[role=alert]", HTMLElement);
  // Without these, the page goes on saying what publishing needs.
  if (!("webkitdirectory" in folder) || crypto.subtle === undefined) return;

  const say = (text: PublicationText) => form.getAttribute(`data-${text}`);
  let running: AbortController | undefined;

  function show(progress: Progress): void {
    status.textContent = say(progress.phase);
    if (progress.done === undefined || progress.total === undefined) {
      // Under way, with no end in sight.
      bar.removeAttribute("value");
    } else {
      bar.max = Math.max(progress.total, 1);
      bar.value = progress.done;
    }
  }

  // While a publication runs, the only thing to do is to cancel it. The
  // button that comes is where the focus goes, unless someone has gone
  // on to another part of the page meanwhile: a button that goes would
  // leave the focus nowhere.
  function busy(now: boolean): void {
    const [going, coming] = now ? [send, cancel] : [cancel, send];
    const at = document.activeElement;
    const elsewhere = at !== null && at !== document.body && !form.contains(at);
    folder.disabled = now;
    going.hidden = true;
    coming.hidden = false;
    bar.hidden = !now;
    if (!elsewhere) coming.focus();
  }

  // What was said of a folder says nothing of the next.
  function forget(): void {
    problem.textContent = "";
    folder.removeAttribute("aria-invalid");
  }

  const warn = (event: BeforeUnloadEvent) => event.preventDefault();

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (running !== undefined) return;
    running = new AbortController();
    forget();
    const chosen = [...(folder.files ?? [])].map((file) => ({
      path: file.webkitRelativePath,
      bytes: file,
    }));
    busy(true);
    addEventListener("beforeunload", warn);
    const outcome = await publish(siteIn(chosen), {
      fetch: (...asked) => fetch(...asked),
      versions: form.getAttribute("data-versions") ?? "",
      signal: running.signal,
      tell: show,
    });
    removeEventListener("beforeunload", warn);
    running = undefined;
    if (outcome.kind === "published") {
      status.textContent = say("published");
      // The list of the versions comes from the application: the page is
      // read again from this section, which the list follows.
      history.replaceState(null, "", `#${section.id}`);
      location.reload();
      return;
    }
    busy(false);
    status.textContent = "";
    problem.textContent = say(textOf(outcome));
    if (outcome.kind === "refused") folder.setAttribute("aria-invalid", "true");
  });
  cancel.addEventListener("click", () => running?.abort());
  folder.addEventListener("change", forget);

  part(section, ".needs-script", HTMLElement).hidden = true;
  form.hidden = false;
}

const section = document.querySelector("#publish");
if (section !== null) start(section);
