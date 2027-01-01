// What the pages that let people in share: the list of who was let in, the
// form that lets someone in, and why it may not.
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import {
  emailAddress,
  giveAccess,
  invalidEmail,
  type Message,
  ownAddress,
  remove,
  tooManyGrants,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { FieldForm, RefusalSummary, type Refused } from "./parts.tsx";

// Why someone was not let in, for the owner of the space.
export type AccessRefusal = "invalid-email" | "own-address" | "too-many-grants";

const REFUSALS = {
  "invalid-email": invalidEmail,
  "own-address": ownAddress,
  "too-many-grants": tooManyGrants(LIMITS.grantsPerSpace),
} satisfies Record<AccessRefusal, Message>;

// What just kept the owner from letting someone in: first in the page.
export function AccessProblem(props: {
  readonly language: Language;
  readonly why: AccessRefusal;
}) {
  return (
    <RefusalSummary
      language={props.language}
      field="email"
      message={REFUSALS[props.why]}
    />
  );
}

// Some people who were let in, each with the button that takes that back,
// sent to removal. named is what a screen reader calls the button of each,
// which it reads apart from its line.
export function Viewers(props: {
  readonly language: Language;
  readonly removal: string;
  readonly viewers: readonly Email[];
  readonly named: (email: Email) => Message;
}) {
  const { language } = props;
  return (
    <ul class="list">
      {props.viewers.map((email) => (
        <li>
          <span>{email}</span>
          <form method="post" action={props.removal}>
            <input type="hidden" name="email" value={email} />
            <button
              class="plain"
              type="submit"
              aria-label={props.named(email)[language]}
            >
              {remove[language]}
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}

// The form that lets someone in by their address, sent to action, and what
// just kept it from being taken, if anything did.
export function GiveAccess(props: {
  readonly language: Language;
  readonly title: Message;
  readonly action: string;
  // What happens once someone is let in, which the owner is to know.
  readonly hint: Message;
  readonly refused: Refused<AccessRefusal> | undefined;
}) {
  const { refused } = props;
  return (
    <FieldForm
      language={props.language}
      title={props.title}
      action={props.action}
      field="email"
      label={emailAddress}
      type="email"
      longest={LIMITS.emailLength}
      button={giveAccess}
      hint={props.hint}
      refused={
        refused && {
          sent: refused.sent,
          invalid: refused.why !== "too-many-grants",
        }
      }
    />
  );
}
