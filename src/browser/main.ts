// What the page of a prototype runs in the browser: it finds the form
// that publishes a version in the document and hands it to form.ts,
// which holds everything the form does.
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
    wait: (milliseconds) =>
      new Promise((resolve) => setTimeout(resolve, milliseconds)),
    versions: told(form, "data-versions"),
    path: told(form, "data-page"),
    anchor: section.id,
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

const section = document.querySelector("#publish");
if (section !== null) start(section);
