import { afterEach, beforeEach, expect, test, vi } from "vitest";

const said = vi.spyOn(console, "error");

beforeEach(() => {
  vi.resetModules();
  said.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

// Loads the check as a Node of that version does, and tells what it ends
// the process with.
async function on(node: string) {
  const exit = vi.fn();
  vi.stubGlobal("process", { versions: { node }, exit });
  await import("../../src/publisher/oldest-node.ts");
  return exit.mock.calls;
}

test("lets the script go on from Node 20", async () => {
  expect(await on("20.0.0")).toEqual([]);
  expect(said).not.toHaveBeenCalled();
});

test("ends it before, and says why", async () => {
  expect(await on("18.20.8")).toEqual([[2]]);
  expect(said.mock.calls).toEqual([
    [
      "Nothing was published: this needs Node 20 or later, and runs on Node 18.20.8. Run it again with a later one.",
    ],
  ]);
});
