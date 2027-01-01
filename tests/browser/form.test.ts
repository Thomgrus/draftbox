import { describe, expect, test } from "vitest";
import {
  canPublish,
  type Page,
  publishingForm,
} from "../../src/browser/form.ts";
import { setup, VERSIONS } from "./owner-browser.ts";

const ORIGIN = "https://draftbox.example";
const PATH = "/spaces/space1xxxxxx/prototypes/proto1xxxxxx";
// Where the page says that its first version is online, and where it lists
// them.
const ONLINE = `${ORIGIN}${PATH}#version-1`;
const LISTED = `${ORIGIN}${PATH}#versions`;
const INDEX = "<h1>Hero</h1>";

// A file as a browser gives it from a folder someone chose.
const chosen = (path: string, text: string) =>
  Object.assign(new Blob([text]), { webkitRelativePath: path });
const LANDING = [
  chosen("landing/index.html", INDEX),
  chosen("landing/css/style.css", "h1 { color: teal; }"),
  chosen("landing/.env", "SECRET=1"),
];

type Chosen = Page<string>["folder"]["files"];
type Leaving = { preventDefault(): void };

// What stands for the page of a prototype, as a browser brought it back
// from a publication that was under way, with the focus on its field:
// what the form does to it, and what it shows. A text of the page is the
// name of the attribute that holds it.
function pageOf(
  fetch: typeof globalThis.fetch,
  files: Chosen,
  // Where the page is, from the address of the application.
  where = PATH,
) {
  const hidden = new Set(["send"]);
  const part = (name: string) => ({
    toggleAttribute(attribute: string, has: boolean) {
      if (attribute !== "hidden") return;
      if (has) hidden.add(name);
      else hidden.delete(name);
    },
    focus: () => shown.focused.push(name),
  });
  const shown: {
    readonly hidden: Set<string>;
    readonly focused: string[];
    invalid: string | undefined;
    endless: number;
    readonly went: string[];
    readonly warnings: Set<(event: Leaving) => void>;
    at: string | null;
    // How long each timer that was set was for, and those that are on.
    readonly waits: number[];
    readonly timers: Set<number>;
    // Whether the timers set from now on are left on, or over at once.
    holding: boolean;
  } = {
    hidden,
    focused: [],
    invalid: undefined,
    endless: 0,
    went: [],
    warnings: new Set(),
    at: "field",
    waits: [],
    timers: new Set(),
    holding: false,
  };
  const line = (textContent: string | null) => ({ textContent });
  const page = {
    folder: {
      disabled: true,
      files,
      setAttribute(name: string, value: string) {
        if (name === "aria-invalid") shown.invalid = value;
      },
      removeAttribute(name: string) {
        if (name === "aria-invalid") shown.invalid = undefined;
      },
    },
    send: part("send"),
    cancel: part("cancel"),
    bar: {
      ...part("bar"),
      max: 0,
      value: 0,
      removeAttribute(name: string) {
        if (name === "value") shown.endless += 1;
      },
    },
    status: line("left"),
    problem: line(""),
    form: {
      getAttribute: (name: string) => `<${name}>`,
      contains: (place: string) => place === "field",
    },
    document: {
      get activeElement() {
        return shown.at;
      },
      body: "body",
    },
    location: {
      href: `${ORIGIN}${where}`,
      replace: (address: string) => shown.went.push(`replace ${address}`),
      reload: () => shown.went.push("reload"),
    },
    window: {
      addEventListener(type: string, warn: (event: Leaving) => void) {
        if (type === "beforeunload") shown.warnings.add(warn);
      },
      removeEventListener(type: string, warn: (event: Leaving) => void) {
        if (type === "beforeunload") shown.warnings.delete(warn);
      },
      setTimeout(handler: () => void, milliseconds: number) {
        const timer = shown.waits.push(milliseconds);
        if (shown.holding) shown.timers.add(timer);
        else queueMicrotask(handler);
        return timer;
      },
      clearTimeout: (timer: number) => shown.timers.delete(timer),
    },
    fetch,
    versions: VERSIONS,
    path: PATH,
    latest: 0,
  } satisfies Page<string>;
  return { page, shown };
}

// The application answers by itself; the storage answers when let.
async function held(files: Chosen = LANDING) {
  const storage = Promise.withResolvers<undefined>();
  const browser = await setup(async (address, init) => {
    if (address.startsWith("/api/")) return undefined;
    await Promise.race([
      storage.promise,
      new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(new DOMException("given up", "AbortError")),
        );
      }),
    ]);
    return undefined;
  });
  const { page, shown } = pageOf(browser.fetch, files);
  return { ...browser, page, shown, let: () => storage.resolve(undefined) };
}

const sending = (asked: readonly { readonly address: string }[]) =>
  asked.filter(({ address }) => !address.startsWith("/api/")).length;

describe("the form that publishes a version", () => {
  test("starts with its field and its button to send, whatever a browser brought back, and leaves the focus where it is", async () => {
    const { fetch } = await setup();
    const { page, shown } = pageOf(fetch, LANDING);

    publishingForm(page);

    expect(page.folder.disabled).toBe(false);
    expect([...shown.hidden].toSorted()).toEqual(["bar", "cancel"]);
    expect(shown.focused).toEqual([]);
  });

  test("while it publishes, shows where the publication is and lets it be cancelled alone, and warns whoever leaves", async () => {
    const { page, shown, asked, let: letGo } = await held();
    const form = publishingForm(page);

    const publishing = form.submit();
    await expect.poll(() => sending(asked)).toBe(2);

    expect(page.folder.disabled).toBe(true);
    expect([...shown.hidden]).toEqual(["send"]);
    expect(shown.focused).toEqual(["cancel"]);
    expect(page.status.textContent).toBe("<data-sending>");
    expect(page.bar).toMatchObject({ max: 2, value: 0 });
    expect(shown.endless).toBe(0);
    let prevented = 0;
    for (const warn of shown.warnings) {
      warn({
        preventDefault() {
          prevented += 1;
        },
      });
    }
    expect(prevented).toBe(1);

    letGo();
    await publishing;
  });

  test("publishes the folder as the site, its own name in no path and without what it hides, then has the page got again where it says that the version is online, the form as it was", async () => {
    const { page, shown, versions, let: letGo } = await held();
    const form = publishingForm(page);
    letGo();

    await form.submit();

    expect(await versions()).toEqual([{ number: 1, files: 2, size: 32 }]);
    expect(page.status.textContent).toBe("<data-published>");
    expect(page.problem.textContent).toBe("");
    // Endless once every content is sent, while the version is published.
    expect(shown.endless).toBe(1);
    expect(page.bar).toMatchObject({ max: 2, value: 2 });
    expect(shown.went).toEqual([`replace ${ONLINE}`, "reload"]);
    expect(shown.warnings.size).toBe(0);
    // Nothing more to do while the page leaves.
    expect(page.folder.disabled).toBe(true);
    expect([...shown.hidden]).toEqual(["send"]);
    expect(shown.focused).toEqual(["cancel"]);
  });

  test("sends nothing more once it has published, while the page leaves", async () => {
    const { page, asked, let: letGo } = await held();
    const form = publishingForm(page);
    letGo();
    await form.submit();
    const before = asked.length;

    await form.submit();

    expect(asked).toHaveLength(before);
  });

  test.each([[`${PATH}#publish`], [`${PATH}#versions`]])(
    "at its own address, whatever the fragment, %s: reads the page again",
    async (where) => {
      const { fetch } = await setup();
      const { page, shown } = pageOf(fetch, LANDING, where);

      await publishingForm(page).submit();

      expect(shown.went).toEqual([`replace ${ONLINE}`, "reload"]);
    },
  );

  test.each([
    [`${PATH}/access`],
    [`${PATH}?from=elsewhere`],
    [`${PATH}?`],
    // The same page to the application, and another address to a browser.
    [PATH.replace("proto1", "%70roto1")],
    [`/${PATH}`],
  ])(
    "at any other address, %s, as when the page answers a form: gets the page, and does not read again what would send the form again",
    async (where) => {
      const { fetch } = await setup();
      const { page, shown } = pageOf(fetch, LANDING, where);

      await publishingForm(page).submit();

      expect(shown.went).toEqual([`replace ${ONLINE}`]);
    },
  );

  test("gets the page again when nothing is known of the publication, and says nothing of the version meanwhile", async () => {
    const { fetch } = await setup((address) => {
      if (address === VERSIONS) throw new TypeError("no answer");
      return undefined;
    });
    const { page, shown } = pageOf(fetch, LANDING);

    await publishingForm(page).submit();

    expect(page.status.textContent).toBe("<data-unknown>");
    expect(page.problem.textContent).toBe("");
    expect(shown.went).toEqual([`replace ${LISTED}`, "reload"]);
    expect(page.folder.disabled).toBe(true);
  });

  test("asks for the publication again a moment after its answer is lost, and says that the version is published", async () => {
    let lost = false;
    const { fetch, versions } = await setup((address) => {
      if (address !== VERSIONS || lost) return undefined;
      lost = true;
      throw new TypeError("no answer");
    });
    const { page, shown } = pageOf(fetch, LANDING);

    await publishingForm(page).submit();

    expect(shown.waits).toEqual([1000]);
    expect(page.status.textContent).toBe("<data-published>");
    expect(await versions()).toEqual([{ number: 1, files: 2, size: 32 }]);
  });

  test("says that it waits while the application removes a content, with a bar that has no end, then that it is to be tried again later, without a word against the folder", async () => {
    const browser = await setup();
    await browser.removing([{ path: "index.html", bytes: new Blob([INDEX]) }]);
    const { page, shown } = pageOf(browser.fetch, LANDING);
    const said: (string | null)[] = [];
    const { setTimeout } = page.window;
    page.window.setTimeout = (handler, milliseconds) => {
      said.push(page.status.textContent);
      return setTimeout(handler, milliseconds);
    };

    await publishingForm(page).submit();

    expect(shown.waits).toEqual([1000, 2000, 4000, 8000]);
    expect(new Set(said)).toEqual(new Set(["<data-waiting>"]));
    expect(shown.endless).toBe(4);
    expect(page.problem.textContent).toBe("<data-removing>");
    expect(shown.invalid).toBeUndefined();
    expect(page.status.textContent).toBe("");
    expect(shown.went).toEqual([]);
  });

  test("lets go of its timer when it is cancelled while it waits for the application to remove a content", async () => {
    const browser = await setup();
    await browser.removing([{ path: "index.html", bytes: new Blob([INDEX]) }]);
    const { page, shown } = pageOf(browser.fetch, LANDING);
    shown.holding = true;
    const form = publishingForm(page);
    const publishing = form.submit();
    await expect.poll(() => shown.timers.size).toBe(1);

    form.cancel();
    await publishing;

    expect(shown.timers).toEqual(new Set());
    expect(shown.waits).toEqual([1000]);
    expect(page.status.textContent).toBe("<data-cancelled>");
  });

  test("sets no timer when it is cancelled as the application says that it is removing a content", async () => {
    let cancelling = () => {};
    const browser = await setup(async (address, init, api) => {
      if (address !== `${VERSIONS}/prepare`) return undefined;
      const answered = await api(address, init);
      cancelling();
      return answered;
    });
    await browser.removing([{ path: "index.html", bytes: new Blob([INDEX]) }]);
    const { page, shown } = pageOf(browser.fetch, LANDING);
    shown.holding = true;
    const form = publishingForm(page);
    cancelling = form.cancel;

    await form.submit();

    expect(shown.waits).toEqual([]);
    expect(page.status.textContent).toBe("<data-cancelled>");
  });

  test("says of the field that a file can no longer be read", async () => {
    const { fetch } = await setup();
    const changed = Object.assign(chosen("landing/index.html", INDEX), {
      arrayBuffer: () => Promise.reject(new Error("NotReadableError")),
    });
    const { page, shown } = pageOf(fetch, [changed]);

    await publishingForm(page).submit();

    expect(page.problem.textContent).toBe("<data-unreadable>");
    expect(shown.invalid).toBe("true");
    expect(page.folder.disabled).toBe(false);
    expect(shown.went).toEqual([]);
  });

  test("shows a bar that has something to fill when nothing is to send", async () => {
    const { fetch } = await setup();
    const first = pageOf(fetch, LANDING);
    await publishingForm(first.page).submit();
    const { page } = pageOf(fetch, LANDING);

    await publishingForm(page).submit();

    expect(page.bar).toMatchObject({ max: 1, value: 0 });
  });

  test("says that nothing changed when the version online has the very files of the folder, gives the form back, and forgets it when another folder is chosen", async () => {
    const { fetch, versions } = await setup();
    await publishingForm(pageOf(fetch, LANDING).page).submit();
    // The page as it is got again.
    const { page, shown } = pageOf(fetch, LANDING);
    const form = publishingForm({ ...page, latest: 1 });

    await form.submit();

    expect(page.status.textContent).toBe("<data-unchanged>");
    expect(page.problem.textContent).toBe("");
    expect(shown.invalid).toBeUndefined();
    expect(shown.focused).toEqual(["cancel", "send"]);
    expect(page.folder.disabled).toBe(false);
    expect(shown.went).toEqual([]);
    expect(await versions()).toHaveLength(1);

    form.forget();

    expect(page.status.textContent).toBe("");

    // A file that changed makes the next version.
    page.folder.files = [chosen("landing/index.html", "<h1>New</h1>")];
    await form.submit();

    expect(shown.went).toEqual([
      `replace ${ORIGIN}${PATH}#version-2`,
      "reload",
    ]);
  });

  test("does not start a publication while one is under way", async () => {
    const { page, asked, let: letGo } = await held();
    const form = publishingForm(page);

    const publishing = form.submit();
    await form.submit();
    letGo();
    await publishing;

    expect(asked.filter(({ address }) => address === VERSIONS)).toHaveLength(1);
  });

  test("says why a folder is not taken, at its field, gives the form back with the focus on its button, and forgets it when another folder is chosen", async () => {
    const { fetch, asked } = await setup();
    const { page, shown } = pageOf(fetch, [chosen("drafts/notes.html", "")]);
    const form = publishingForm(page);

    await form.submit();

    expect(page.problem.textContent).toBe("<data-missing-entry-page>");
    expect(shown.invalid).toBe("true");
    expect(page.status.textContent).toBe("");
    expect(page.folder.disabled).toBe(false);
    expect([...shown.hidden].toSorted()).toEqual(["bar", "cancel"]);
    expect(shown.focused).toEqual(["cancel", "send"]);
    expect(shown.warnings.size).toBe(0);
    expect(asked).toEqual([]);

    form.forget();

    expect(page.problem.textContent).toBe("");
    expect(shown.invalid).toBeUndefined();
  });

  test("forgets what it said of a folder when it is sent again", async () => {
    const { fetch } = await setup();
    const { page, shown } = pageOf(fetch, [chosen("drafts/notes.html", "")]);
    const form = publishingForm(page);
    await form.submit();
    page.folder.files = LANDING;

    await form.submit();

    expect(page.problem.textContent).toBe("");
    expect(shown.invalid).toBeUndefined();
    expect(page.status.textContent).toBe("<data-published>");
  });

  test.each([
    ["with no path", [chosen("", INDEX), chosen("", "h1 {}")]],
    ["by their names alone", [chosen("index.html", INDEX)]],
  ])(
    "says that the browser gave no folder when the files come %s, and starts nothing",
    async (_, files) => {
      const { fetch, asked, versions } = await setup();
      const { page, shown } = pageOf(fetch, files);
      const form = publishingForm(page);

      await form.submit();

      expect(page.problem.textContent).toBe("<data-no-folder>");
      expect(shown.invalid).toBe("true");
      expect(shown.focused).toEqual([]);
      expect(shown.warnings.size).toBe(0);
      expect(asked).toEqual([]);

      // Another folder can be sent then.
      page.folder.files = LANDING;
      await form.submit();
      expect(await versions()).toHaveLength(1);
    },
  );

  test("takes a field that holds no file for a folder with no entry page", async () => {
    const { fetch } = await setup();
    const { page } = pageOf(fetch, null);

    await publishingForm(page).submit();

    expect(page.problem.textContent).toBe("<data-missing-entry-page>");
  });

  test("gives up a publication that is cancelled, says so, and can publish again", async () => {
    const { page, shown, asked, versions, let: letGo } = await held();
    const form = publishingForm(page);
    const publishing = form.submit();
    await expect.poll(() => sending(asked)).toBe(2);

    form.cancel();
    await publishing;

    // Told as what someone chose, not as a problem.
    expect(page.status.textContent).toBe("<data-cancelled>");
    expect(page.problem.textContent).toBe("");
    expect(shown.invalid).toBeUndefined();
    expect(shown.focused).toEqual(["cancel", "send"]);
    expect(shown.went).toEqual([]);
    expect(await versions()).toEqual([]);

    letGo();
    await form.submit();
    expect(await versions()).toHaveLength(1);
  });

  test("takes a cancellation with nothing under way for nothing", async () => {
    const { fetch } = await setup();
    const { page } = pageOf(fetch, LANDING);

    publishingForm(page).cancel();

    expect(page.problem.textContent).toBe("");
  });

  test.each([
    ["the storage does not take the files", "memory:", "<data-unsent>"],
    ["the application does not answer", `${VERSIONS}/`, "<data-failed>"],
  ])(
    "says so when %s, without a word against the folder",
    async (_, silent, text) => {
      const { fetch } = await setup((address) => {
        if (address.startsWith(silent)) throw new TypeError("no answer");
        return undefined;
      });
      const { page, shown } = pageOf(fetch, LANDING);

      await publishingForm(page).submit();

      expect(page.problem.textContent).toBe(text);
      expect(shown.invalid).toBeUndefined();
      expect(page.status.textContent).toBe("");
      expect(page.folder.disabled).toBe(false);
    },
  );

  test.each([
    ["nowhere", null, ["cancel", "send"]],
    ["on the page as a whole", "body", ["cancel", "send"]],
    ["on another part of the page", "share", []],
  ])(
    "moves the focus to the button that comes when it is %s, and only then",
    async (_, at, focused) => {
      const { fetch } = await setup();
      const { page, shown } = pageOf(fetch, [chosen("drafts/a.html", "")]);
      shown.at = at;

      await publishingForm(page).submit();

      expect(shown.focused).toEqual(focused);
    },
  );
});

describe("what publishing takes of a browser", () => {
  const all = {
    folder: { webkitdirectory: false },
    subtle: {},
    text: { isWellFormed: () => true },
  };

  test("is there when a field gives a folder, hashes are made and a path can be told", () => {
    expect(canPublish(all)).toBe(true);
  });

  test.each([
    ["a field that gives a folder", { folder: {} }],
    ["hashes", { subtle: undefined }],
    ["what tells a path", { text: {} }],
  ])("is not without %s", (_, without) => {
    expect(canPublish({ ...all, ...without })).toBe(false);
  });
});
