const CONTROL_CHARACTER = /\p{Cc}/u;

// What Unicode has shown as nothing: marks of direction, words hidden in
// tags. Not the two joiners, which Persian, the scripts of India and many
// emoji are spelled with, nor the two marks that choose how an emoji looks.
const INVISIBLE =
  /(?!\u200c|\u200d|\ufe0e|\ufe0f)\p{Default_Ignorable_Code_Point}/gu;

// Text as someone who reads it sees it. A program that reads every
// character would otherwise be told more than the person it works for.
export function asSeen(input: string): string {
  return input.replaceAll(INVISIBLE, "");
}

// Text that can be stored and shown as it is: well-formed Unicode with no
// control character.
export function isPlainText(input: string): boolean {
  return input.isWellFormed() && !CONTROL_CHARACTER.test(input);
}
