// The button that copies an address. It knows the page by the little it
// uses of it, which main.ts takes from the document.

export type Copy = {
  // Holds the address and each text it says, in the language of the page.
  readonly button: {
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
  const held = (name: string) => button.getAttribute(`data-${name}`) ?? "";
  button.toggleAttribute("hidden", clipboard === undefined);
  return async function copy(): Promise<void> {
    // Emptied first: said again, the same words are read out again.
    status.textContent = "";
    const copied = await clipboard?.writeText(held("copy")).then(
      () => true,
      () => false,
    );
    status.textContent = held(copied === true ? "copied" : "uncopied");
  };
}
