import { createdOn, type Message, problemTitle } from "../messages.ts";
import type { Language } from "../preferences.ts";

// The day of a date, as language writes it. The same day wherever the page
// is read: the one it is at the meridian of Greenwich.
function dayOf(date: Date, language: Language) {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

// Some things of one kind, each a link under its name, with the day it was
// created.
export function Listing(props: {
  readonly language: Language;
  readonly items: readonly {
    readonly href: string;
    readonly name: string;
    readonly createdAt: Date;
  }[];
}) {
  return (
    <ul class="list">
      {props.items.map((item) => (
        <li>
          <a href={item.href}>{item.name}</a>
          <time datetime={item.createdAt.toISOString()}>
            {createdOn(dayOf(item.createdAt, props.language))[props.language]}
          </time>
        </li>
      ))}
    </ul>
  );
}

// What was sent to a form that was just refused, and why.
export type Refused<Why> = { readonly sent: string; readonly why: Why };

// What just kept a form from being taken: first in the page, and where
// reading starts. field is the one to go back to.
export function RefusalSummary(props: {
  readonly language: Language;
  readonly field: string;
  readonly message: Message;
}) {
  return (
    <section
      class="problem"
      aria-labelledby="problem"
      tabIndex={-1}
      // The page answers a form just sent, and with no script nothing
      // else moves the focus to what is wrong. Spelled in camel case for
      // Biome to see it, and empty for the markup to be valid.
      // biome-ignore lint/a11y/noAutofocus: the answer to a form just sent
      autoFocus=""
    >
      <h2 id="problem">{problemTitle[props.language]}</h2>
      <a id="refusal" href={`#${props.field}`}>
        {props.message[props.language]}
      </a>
    </section>
  );
}

// A form of one field of text, under its title.
export function FieldForm(props: {
  readonly language: Language;
  readonly title: Message;
  readonly action: string;
  readonly field: string;
  readonly label: Message;
  readonly longest: number;
  readonly button: Message;
  // What the field was sent when the form was just refused, and whether
  // that is what was wrong.
  readonly refused:
    | { readonly sent: string; readonly invalid: boolean }
    | undefined;
}) {
  const { language, field, refused } = props;
  return (
    <section>
      <h2>{props.title[language]}</h2>
      <form class="field" method="post" action={props.action}>
        <label htmlFor={field}>{props.label[language]}</label>
        <input
          id={field}
          name={field}
          type="text"
          required
          maxlength={props.longest}
          autocomplete="off"
          value={refused?.sent}
          aria-invalid={refused?.invalid === true ? "true" : undefined}
          aria-describedby={refused === undefined ? undefined : "refusal"}
        />
        <button class="button main" type="submit">
          {props.button[language]}
        </button>
      </form>
    </section>
  );
}
