import { afterEach, beforeEach, expect, test, vi } from "vitest";

// What the process does in place of ending, in this test.
const ENDED = new Error("ended");

// The module of this test alone, with nothing to do last yet, and the
// codes that the process was ended with, which it is not.
async function exiting() {
  vi.resetModules();
  const ended: unknown[] = [];
  vi.spyOn(process, "exit").mockImplementation((code) => {
    ended.push(code);
    throw ENDED;
  });
  return { ...(await import("../../../src/adapters/node/exit.ts")), ended };
}

// A task that ends when told to, and how many times it was begun.
function deferred() {
  let done = () => {};
  const begun: unknown[] = [];
  const task = () =>
    new Promise<void>((resolve) => {
      begun.push(undefined);
      done = resolve;
    });
  return { task, begun, done: () => done() };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  process.exitCode = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("ends the process at once with the code it is given, when there is nothing to do last", async () => {
  const { exit, ended } = await exiting();

  expect(() => exit(3)).toThrow(ENDED);

  expect(ended).toEqual([3]);
});

test("ends the process with its exit code unless given one", async () => {
  const { exit, ended } = await exiting();
  process.exitCode = 4;

  expect(() => exit()).toThrow(ENDED);

  expect(ended).toEqual([4]);
});

test("ends the process once what it does last is done", async () => {
  const { exit, lastly, ended } = await exiting();
  const last = deferred();
  lastly(last.task);

  const exited = exit(1);
  await vi.advanceTimersByTimeAsync(4_000);
  const before = [...ended];
  last.done();

  await expect(exited).rejects.toBe(ENDED);
  expect(before).toEqual([]);
  expect(ended).toEqual([1]);
  expect(last.begun).toHaveLength(1);
});

test("ends the process once its patience is over, when what it does last never ends", async () => {
  const { exit, lastly, ended } = await exiting();
  lastly(() => new Promise(() => {}));

  const exited = expect(exit(2)).rejects.toBe(ENDED);
  await vi.advanceTimersByTimeAsync(4_999);
  const before = [...ended];
  await vi.advanceTimersByTimeAsync(1);

  await exited;
  expect(before).toEqual([]);
  expect(ended).toEqual([2]);
});

test.each([
  ["fails", () => Promise.reject(new Error("not sent"))],
  [
    "throws",
    () => {
      throw new Error("not sent");
    },
  ],
])("ends the process when what it does last %s", async (_, task) => {
  const { exit, lastly, ended } = await exiting();
  lastly(task);

  await expect(exit(1)).rejects.toBe(ENDED);

  expect(ended).toEqual([1]);
});

test("ends the process at once when told to end again while it does what it does last", async () => {
  const { exit, lastly, ended } = await exiting();
  const last = deferred();
  lastly(last.task);

  const first = exit(0);

  expect(() => exit(1)).toThrow(ENDED);
  last.done();
  await expect(first).rejects.toBe(ENDED);
  expect(ended).toEqual([1, 0]);
  expect(last.begun).toHaveLength(1);
});

test("leaves a process whose work is done to end by itself, when there is nothing to do last", async () => {
  const { end, ended } = await exiting();

  expect(end()).toBeUndefined();
  expect(ended).toEqual([]);
});

test("ends a process whose work is done, with its exit code, once what it does last is done", async () => {
  const { end, lastly, ended } = await exiting();
  const last = deferred();
  lastly(last.task);
  process.exitCode = 5;

  const ending = end();
  last.done();

  await expect(ending).rejects.toBe(ENDED);
  expect(ended).toEqual([5]);
});
