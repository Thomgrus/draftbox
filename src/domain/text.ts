const CONTROL_CHARACTER = /\p{Cc}/u;

// Text that can be stored and shown as it is: well-formed Unicode with no
// control character.
export function isPlainText(input: string): boolean {
  return input.isWellFormed() && !CONTROL_CHARACTER.test(input);
}
