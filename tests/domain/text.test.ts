import { expect, test } from "vitest";
import { asSeen } from "../../src/domain/text.ts";

test.each([
  ["marks of direction", "a\u202eb\u200fc", "abc"],
  ["words hidden in tags", "a\u{e0068}\u{e0069}b", "ab"],
  ["bytes hidden in variation selectors", "a\ufe01\u{e0100}\u{e01ef}b", "ab"],
  ["breaks and spaces of no width", "a\u200b\u2060\ufeffb", "ab"],
  ["letters that show nothing", "a\u3164\u115fb", "ab"],
])("leaves %s out of a text as it is seen", (_, text, seen) => {
  expect(asSeen(text)).toBe(seen);
});

test.each([
  ["what any language writes", "Été 夏 صيف <b>&amp;</b>\u00a0!"],
  ["the joiners of Persian and of emoji", "می\u200cخواهم 👩\u200d💻"],
  ["how an emoji looks", "❤\ufe0f ❤\ufe0e"],
])("keeps %s", (_, text) => {
  expect(asSeen(text)).toBe(text);
});
