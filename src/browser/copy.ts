// The button that copies an address. It knows the page by the little it
// uses of it, which main.ts takes from the document.

export type Copy = {
  // Its value is the address. It holds each text it says too, in the
  // language of the page.
  readonly button: {
    readonly value: string;
    toggleAttribute(name: "hidden", has: boolean): void;
    getAttribute(name: string): string | null;
  };
  // Where it says what came of it, which a screen reader reads out.
  readonly status: { textContent: string | null };
  // Undefined in a browser that has none, or gives none to this page.
  readonly clipboard: { writeText(text: string): Promise<void> } | undefined;
};

// Shows the button, in a browser that can copy, and tells what pressing it
// does. Without it, the address is there to be selected.
export function copying({ button, status, clipboard }: Copy) {
  const say = (outcome: "copied" | "uncopied") => () => {
    status.textContent = button.getAttribute(`data-${outcome}`);
  };
  button.toggleAttribute("hidden", clipboard === undefined);
  return function copy() {
    // Emptied first: said again, the same words are read out again.
    status.textContent = "";
    return clipboard
      ?.writeText(button.value)
      .then(say("copied"), say("uncopied"));
  };
}
