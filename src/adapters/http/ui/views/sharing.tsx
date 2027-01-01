// What the pages that let people in share: the list of who was let in, the
// form that lets someone in and why it may not, what was just done, and the
// address to send.
import type { Child } from "hono/jsx";
import type { Email } from "../../../../domain/email.ts";
import { LIMITS } from "../../../../domain/limits.ts";
import type { JustDone } from "../just-done.ts";
import {
  addressCopied,
  addressNotCopied,
  copyAddress,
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
  readonly action: string;
  // Whether something else is what the page is most come to for.
  readonly aside?: true;
  readonly refused: Refused<AccessRefusal> | undefined;
}) {
  const { refused } = props;
  return (
    <FieldForm
      language={props.language}
      action={props.action}
      field="email"
      label={emailAddress}
      type="email"
      longest={LIMITS.emailLength}
      button={giveAccess}
      {...(props.aside && { aside: true })}
      refused={
        refused && {
          sent: refused.sent,
          invalid: refused.why !== "too-many-grants",
        }
      }
    />
  );
}

// What was just done to the access of someone, where it was done: reading
// starts there. Told only if it is still so when the page is shown.
export function AccessDone(props: {
  readonly language: Language;
  readonly done: JustDone | undefined;
  // Who has the access by now.
  readonly listed: readonly Email[];
  // Who keeps an access of another kind once this one is taken back.
  readonly otherwise: readonly Email[];
  // What follows their address, for each thing that may have been done.
  readonly says: {
    readonly given: Message;
    readonly takenBack: Message;
    readonly keptOtherwise: Message;
  };
  // What to send someone who was just let in.
  readonly children: Child;
}) {
  const { language, done, listed, otherwise, says } = props;
  if (done === undefined) return null;
  const { did, email } = done;
  const given = did === "gave";
  if (listed.includes(email) !== given) return null;
  const takenBack = otherwise.includes(email)
    ? says.keptOtherwise
    : says.takenBack;
  return (
    <section
      class="done"
      aria-labelledby="done"
      tabIndex={-1}
      // The page answers a form just sent, as in RefusalSummary.
      // biome-ignore lint/a11y/noAutofocus: the answer to a form just sent
      autoFocus=""
    >
      <p id="done">
        <strong>{email}</strong> {(given ? says.given : takenBack)[language]}
      </p>
      {given ? props.children : null}
    </section>
  );
}

// An address to send someone, selected whole by one click.
export function Address(props: { readonly address: string }) {
  return (
    <p>
      <code class="address">{props.address}</code>
    </p>
  );
}

// The button that copies an address, beside what else can be done of it.
// The script of src/browser turns it on: until then, and in a browser that
// cannot copy, nothing is there to press that does nothing.
export function CopyAddress(props: {
  readonly language: Language;
  readonly address: string;
  readonly children?: Child;
}) {
  const { language } = props;
  return (
    <div class="copy">
      <button
        type="button"
        hidden
        data-copy={props.address}
        data-copied={addressCopied[language]}
        data-uncopied={addressNotCopied[language]}
      >
        {copyAddress[language]}
      </button>
      {props.children}
      <p role="status" />
    </div>
  );
}
