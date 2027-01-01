const CONTROL_CHARACTER = /\p{Cc}/u;

// Where a character that shows nothing by itself acts on those around it.
// Unicode has narrower rules for joiners (UAX 31, ContextJ of IDNA), on
// properties that an expression cannot ask for.
const ACTING = [
  // In an emoji, whole, as Unicode lists them (UTS 51).
  String.raw`\p{RGI_Emoji}`,
  // On an emoji, to have it look like text.
  String.raw`(?<=\p{ExtPict})\ufe0e`,
  // Between two emoji, one joiner (UAX 29, GB11).
  String.raw`(?<=\p{ExtPict}[\p{EMod}\ufe0f]?)\u200d(?=\p{ExtPict})`,
  // After a letter or a mark, from Arabic to the scripts of India and
  // Sinhala, one joiner.
  String.raw`(?<=[[\u0620-\u0dff]&&[\p{L}\p{M}]])[\u200c\u200d]`,
].join("|");

// Of the characters that Unicode has format others, those that show: the
// signs that Arabic, Syriac and Kaithi write numbers and the like under.
const SIGNS = String.raw`[\u0600-\u08ff\u{110bd}\u{110cd}]`;

// Those characters: what Unicode has a program ignore when it cannot show
// it, what formats others, what ends a line, and the blank of braille. In
// $1, where one acts.
const UNSEEN = new RegExp(
  String.raw`(${ACTING})|[\p{DI}[\p{Cf}--${SIGNS}]\p{Zl}\p{Zp}\u2800]`,
  "gv",
);

// Text as someone who reads it sees it. A program that reads every
// character would otherwise be told more than the person it works for.
export function asSeen(input: string): string {
  return input.replaceAll(UNSEEN, "$1");
}

// Text that can be stored and shown as it is: well-formed Unicode with no
// control character.
export function isPlainText(input: string): boolean {
  return input.isWellFormed() && !CONTROL_CHARACTER.test(input);
}

// A letter, a digit, a sign or an emoji, but none of those that show
// nothing.
const SEEN = /[[\p{L}\p{N}\p{P}\p{S}]--[\p{DI}\u2800]]/v;

// Whether someone who reads it sees anything at all.
export function showsSomething(input: string): boolean {
  return SEEN.test(input);
}

// Such text that someone can also see something of.
export function isSeenText(input: string): boolean {
  return isPlainText(input) && showsSomething(input);
}
