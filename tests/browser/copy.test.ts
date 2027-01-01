import { expect, test } from "vitest";
import { type Copy, copying } from "../../src/browser/copy.ts";

// The button as the page holds it, with what it says told by the name of
// the attribute that holds it, and what it came to show. What a clipboard
// that takes the text holds.
function setup(clipboard: (held: string[]) => Copy["clipboard"]) {
  const held: string[] = [];
  const shown = { hidden: true, said: ["left"] };
  const copy = copying({
    button: {
      toggleAttribute(name: string, has: boolean) {
        if (name === "hidden") shown.hidden = has;
      },
      getAttribute: (name) => `<${name}>`,
    },
    status: {
      set textContent(text: string) {
        shown.said.push(text);
      },
    },
    clipboard: clipboard(held),
  });
  return { copy, held, shown };
}

test("the button that copies an address is there once it works, copies it, and says so each time", async () => {
  const { copy, held, shown } = setup((kept) => ({
    writeText: async (text) => void kept.push(text),
  }));
  expect(shown).toEqual({ hidden: false, said: ["left"] });

  await copy();
  await copy();

  expect(held).toEqual(["<data-copy>", "<data-copy>"]);
  // Emptied in between, for a screen reader to read the same words again.
  expect(shown.said).toEqual([
    "left",
    "",
    "<data-copied>",
    "",
    "<data-copied>",
  ]);
});

test("the button that copies an address says so when the browser does not let it", async () => {
  const { copy, shown } = setup(() => ({
    writeText: () => Promise.reject(new DOMException("no", "NotAllowedError")),
  }));

  await copy();

  expect(shown.said).toEqual(["left", "", "<data-uncopied>"]);
});

test("the button that copies an address stays hidden in a browser that has no clipboard", async () => {
  const { copy, shown } = setup(() => undefined);
  expect(shown.hidden).toBe(true);

  await copy();

  expect(shown.said).toEqual(["left", "", "<data-uncopied>"]);
});
