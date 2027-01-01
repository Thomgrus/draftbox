// What the page of a prototype runs in the browser: it finds the form
// that publishes a version in the document and hands it to form.ts, and
// each button that copies an address to copy.ts, which hold everything
// these do.
import { copying } from "./copy.ts";
import { canPublish, type Page, publishingForm } from "./form.ts";

function part<Kind extends Element>(
  within: ParentNode,
  selector: string,
  kind: new () => Kind,
): Kind {
  const found = within.querySelector(selector);
  if (!(found instanceof kind)) throw new Error(`the page has no ${selector}`);
  return found;
}

function told(form: Element, name: string): string {
  const value = form.getAttribute(name);
  if (value === null) throw new Error(`the form has no ${name}`);
  return value;
}

function start(section: Element): void {
  const form = part(section, "form", HTMLFormElement);
  const folder = part(form, "input[type=file]", HTMLInputElement);
  const cancel = part(form, "button[type=button]", HTMLButtonElement);
  const page: Page<Element> = {
    folder,
    send: part(form, "button[type=submit]", HTMLButtonElement),
    cancel,
    bar: part(form, "progress", HTMLProgressElement),
    status: part(form, "[role=status]", HTMLElement),
    problem: part(form, "[role=alert]", HTMLElement),
    form,
    document,
    location,
    window,
    fetch: (...asked) => fetch(...asked),
    versions: told(form, "data-versions"),
    path: told(form, "data-page"),
    latest: Number(told(form, "data-latest")),
  };
  const browser = { folder, subtle: crypto.subtle, text: String.prototype };
  if (!canPublish(browser)) return;

  const publishing = publishingForm(page);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void publishing.submit();
  });
  cancel.addEventListener("click", publishing.cancel);
  folder.addEventListener("change", publishing.forget);
  part(section, ".needs-script", HTMLElement).hidden = true;
  form.hidden = false;
}

for (const button of document.querySelectorAll("button")) {
  if (!button.hasAttribute("data-copied")) continue;
  const around = button.parentElement ?? document;
  const status = part(around, "[role=status]", HTMLElement);
  const copy = copying({ button, status, clipboard: navigator.clipboard });
  button.addEventListener("click", () => void copy());
}

// What a page says to whoever is sent to it is where reading starts. A
// browser does so by itself, but for a page that it reads again, as it does
// after a publication.
window.addEventListener("load", () => {
  const told = document.querySelector(":target");
  if (told instanceof HTMLElement) told.focus();
});

const section = document.querySelector("#publish");
if (section !== null) start(section);

// What was just shown pushes down what is under it. Where someone is, which
// may be what the page says to who sent a form, stays in view.
document.querySelector(":focus")?.scrollIntoView({ block: "nearest" });
