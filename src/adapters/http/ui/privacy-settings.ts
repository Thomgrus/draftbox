import type { Brand } from "../../../domain/brand.ts";
import { type Email, parseEmail } from "../../../domain/email.ts";
import type { Result } from "../../../domain/result.ts";
import { isSeenText } from "../../../domain/text.ts";
import type { Language } from "./preferences.ts";

type PublisherName = Brand<string, "PublisherName">;
type Paragraph = Brand<string, "Paragraph">;

// What an installation says of itself on the page about privacy: who
// answers for what it keeps of people, how to write to them, and what is
// true of it alone, as who hosts it.
export type PrivacySettings = {
  readonly publisher: PublisherName;
  readonly contact: Email;
  readonly told: Readonly<Record<Language, readonly Paragraph[]>>;
};

function isPublisherName(input: string): input is PublisherName {
  return isSeenText(input);
}

function isParagraph(input: string): input is Paragraph {
  return isSeenText(input);
}

// The paragraphs of a text, which an empty line sets apart. The lines of
// one are joined, as a browser would. Undefined when one shows nothing.
function paragraphsOf(text: string): readonly Paragraph[] | undefined {
  const paragraphs = text
    .trim()
    .split(/\n\s*\n/)
    .map((each) => each.trim().replaceAll(/\s*\n\s*/g, " "));
  return paragraphs.every(isParagraph) ? paragraphs : undefined;
}

export type PrivacySettingsError =
  | "missing-publisher"
  | "invalid-publisher"
  | "missing-contact"
  | "invalid-contact"
  | "missing-privacy-en"
  | "invalid-privacy-en"
  | "missing-privacy-fr"
  | "invalid-privacy-fr";

// All of them or none: undefined when an installation sets none.
export function parsePrivacySettings(input: {
  readonly publisher: string | undefined;
  readonly contact: string | undefined;
  readonly en: string | undefined;
  readonly fr: string | undefined;
}): Result<PrivacySettings | undefined, PrivacySettingsError> {
  if (Object.values(input).every((setting) => setting === undefined)) {
    return { ok: true, value: undefined };
  }
  if (input.publisher === undefined) {
    return { ok: false, error: "missing-publisher" };
  }
  const publisher = input.publisher.trim();
  if (!isPublisherName(publisher)) {
    return { ok: false, error: "invalid-publisher" };
  }
  if (input.contact === undefined) {
    return { ok: false, error: "missing-contact" };
  }
  const contact = parseEmail(input.contact);
  if (!contact.ok) return { ok: false, error: "invalid-contact" };
  if (input.en === undefined) {
    return { ok: false, error: "missing-privacy-en" };
  }
  const en = paragraphsOf(input.en);
  if (en === undefined) return { ok: false, error: "invalid-privacy-en" };
  if (input.fr === undefined) {
    return { ok: false, error: "missing-privacy-fr" };
  }
  const fr = paragraphsOf(input.fr);
  if (fr === undefined) return { ok: false, error: "invalid-privacy-fr" };
  return {
    ok: true,
    value: { publisher, contact: contact.value, told: { en, fr } },
  };
}
