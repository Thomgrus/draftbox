import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { asSeen, isSeenText } from "../../src/domain/text.ts";

describe("asSeen", () => {
  test.each([
    ["marks of direction", "a\u202eb\u200fc", "abc"],
    ["words hidden in tags", "a\u{e0068}\u{e0069}b", "ab"],
    ["bytes hidden in variation selectors", "a\ufe01\u{e0100}\u{e01ef}b", "ab"],
    ["breaks and spaces of no width", "a\u200b\u2060\ufeffb", "ab"],
    ["letters that show nothing", "a\u3164\u115fb", "ab"],
    ["marks of an annotation", "a\ufff9b\ufffac\ufffbd", "abcd"],
    ["the blank of braille", "a\u2800b", "ab"],
    ["ends of lines and of paragraphs", "a\u2028b\u2029c", "abc"],
    ["controls of the format of hieroglyphs", "𓀀\u{13430}𓀁\u{1343f}", "𓀀𓀁"],
    [
      "joiners between letters that do not join",
      "a\u200cb\u200d夏\u200c",
      "ab夏",
    ],
    ["joiners at the start", "\u200c\u200dم", "م"],
    ["joiners after a digit or a sign of Arabic", "۱\u200c،\u200d", "۱،"],
    ["all joiners of a run but the first", "ی\u200c\u200d\u200cخ", "ی\u200cخ"],
    ["a joiner after what it does not join", "ی\u200b\u200cخ", "یخ"],
    ["a joiner between an emoji and a letter", "👩\u200da\u200d👩", "👩a👩"],
    ["all joiners of a run between emoji", "👩\u200d\u200d💻", "👩💻"],
    ["selectors on what has one look", "a\ufe0f1\ufe0e2\ufe0f", "a12"],
    [
      "all selectors of a run but the first",
      "❤\ufe0f\ufe0e❤\ufe0e\ufe0f",
      "❤\ufe0f❤\ufe0e",
    ],
    ["tags on an emoji that is no flag", "🍎\u{e0067}\u{e007f}", "🍎"],
  ])("leaves %s out", (_, text, seen) => {
    expect(asSeen(text)).toBe(seen);
  });

  test.each([
    ["what any language writes", "Été 夏 صيف <b>&amp;</b>\u00a0!"],
    ["the joiner of Persian", "می\u200cخواهم کتاب\u200cها"],
    ["the joiner of the letters added to Arabic", "\u08a0\u200cم"],
    [
      "the signs of numbers of Arabic, Syriac and Kaithi",
      "\u0600۱ \u06dd۲ \u070fܐ \u08e2۳ \u{110bd}१",
    ],
    ["the joiners of Devanagari", "क्\u200dष क्\u200cष"],
    ["the joiner of Bengali before its virama", "র\u200d্যাব"],
    ["the joiners of Malayalam and Sinhala", "ന്\u200d ශ්\u200dරී"],
    ["how an emoji looks", "❤\ufe0f ❤\ufe0e"],
    ["people and what they do", "👩\u200d💻 👩🏽\u200d💻 🕵\ufe0f\u200d♂\ufe0f"],
    [
      "emoji joined with no selector, as some spell them",
      "🕵🏽\u200d♂ 👁\u200d🗨",
    ],
    ["a family", "👩\u200d👩\u200d👧\u200d👦"],
    ["a keycap", "1\ufe0f\u20e3"],
    [
      "flags",
      "🇫🇷 🏳\ufe0f\u200d🌈 🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}",
    ],
  ])("keeps %s", (_, text) => {
    expect(asSeen(text)).toBe(text);
  });

  const SHOWN = ["a", "1", "夏", "ی", "خ", "क", "्", "👩", "💻", "❤", "🏴"];
  const HIDDEN = [
    ..."\u200c\u200d\ufe0e\ufe0f\ufe00\u200b\u202e\u061c\u3164\u2800\ufff9\u2028",
    ..."\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e007f}\u{e0100}\u{13430}",
  ];
  const shown = fc.constantFrom(...SHOWN);
  const hidden = fc.array(fc.constantFrom(...HIDDEN), { maxLength: 12 });

  test("keeps what shows, and one character at most of what is hidden after each", async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(shown, hidden)), (parts) => {
        const seen = asSeen(
          parts.map(([one, after]) => one + after.join("")).join(""),
        );

        // An emoji is one character here, whatever it is spelled with.
        const left = seen.replaceAll(/\p{RGI_Emoji}/gv, (one) =>
          [...one].filter((part) => SHOWN.includes(part)).join(""),
        );
        const visible = left.replaceAll(/\u200c|\u200d|\ufe0e/gv, "");
        expect(visible).toBe(parts.map(([one]) => one).join(""));
        expect(left).toMatch(
          /^(?:[^\u200c\u200d\ufe0e][\u200c\u200d\ufe0e]?)*$/v,
        );
        expect(asSeen(seen)).toBe(seen);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("isSeenText", () => {
  test.each(["a", "7", "!", "+", "夏", "👩", "\u3164a", " a "])(
    "takes %j",
    (text) => {
      expect(isSeenText(text)).toBe(true);
      expect(asSeen(text)).not.toBe("");
    },
  );

  test.each([
    ["nothing", ""],
    ["spaces", " \u00a0"],
    ["a letter that shows nothing", "\u3164"],
    ["the blank of braille", "\u2800"],
    ["joiners", "\u200c\u200d"],
    ["words hidden in tags", "\u{e0068}\u{e0069}"],
    ["an accent on no letter", "\u0301"],
    ["a control character", "a\tb"],
    ["Unicode that is not well formed", "a\ud800"],
  ])("does not take %s", (_, text) => {
    expect(isSeenText(text)).toBe(false);
  });
});
