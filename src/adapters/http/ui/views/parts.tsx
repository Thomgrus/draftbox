import type { Child } from "hono/jsx";
import type { SpaceSlug } from "../../../../domain/space.ts";
import {
  accessTitle,
  justNow,
  type Message,
  problemTitle,
  prototypesTitle,
  publishedOn,
  settingsTitle,
  spaceSections,
} from "../messages.ts";
import type { Language } from "../preferences.ts";
import { spaceAccessPath, spacePath, spaceSettingsPath } from "../routes.ts";

// The day of a date, as language writes it. The same day wherever the page
// is read: the one it is at the meridian of Greenwich.
export function dayOf(date: Date, language: Language) {
  return new Intl.DateTimeFormat(language, {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

// How long ago something was, for a time in milliseconds that is not above 0,
// or in how long it is, as language writes it: in whole minutes. What is less
// than one away was just now, or is in some seconds.
export function fromNow(time: number, language: Language) {
  const format = new Intl.RelativeTimeFormat(language);
  const minutes = Math.trunc(time / MINUTE);
  if (minutes === 0 && time <= 0) return justNow[language];
  return minutes === 0
    ? format.format(Math.trunc(time / SECOND), "second")
    : format.format(minutes, "minute");
}

// The units a size of a thousand bytes or more is told in, the largest
// first.
const LARGE_UNITS = [
  { unit: "megabyte", bytes: 1_000_000 },
  { unit: "kilobyte", bytes: 1_000 },
] as const;

// A number of bytes, in the largest unit it makes one of, as language
// writes it, with as many digits as digits allows. Cut, not rounded:
// just under a megabyte reads 999 kB, never 1,000 kB.
function sized(
  bytes: number,
  language: Language,
  digits: Intl.NumberFormatOptions,
) {
  const large = LARGE_UNITS.find((one) => bytes >= one.bytes);
  const format = (unit: string, unitDisplay: "short" | "long") =>
    new Intl.NumberFormat(language, {
      style: "unit",
      unit,
      unitDisplay,
      ...digits,
      roundingMode: "trunc",
    });
  // The short name of a byte is the word itself, without the plural: the
  // long name has it.
  return large === undefined
    ? format("byte", "long").format(bytes)
    : format(large.unit, "short").format(bytes / large.bytes);
}

export function sizeOf(bytes: number, language: Language) {
  return sized(bytes, language, { maximumSignificantDigits: 3 });
}

// The most that a size may be, cut to a whole number of its unit, so that
// whatever is no larger than what it reads is taken. In a sentence, its
// number and its unit stay on one line.
export function limitOf(bytes: number, language: Language) {
  return sized(bytes, language, { maximumFractionDigits: 0 }).replace(
    " ",
    "\u00a0",
  );
}

// What a page is about, under the way back to what it is part of, and
// beside it what the page is most come to for, when that is one thing.
export function Heading(props: {
  readonly language: Language;
  readonly back?: { readonly href: string; readonly text: Message };
  readonly title: string;
  // A link or a button, with the classes "button main", or a part of the
  // page that such a button unfolds.
  readonly action?: Child;
}) {
  const { back } = props;
  return (
    <>
      {back === undefined ? null : (
        <a class="back" href={back.href}>
          {back.text[props.language]}
        </a>
      )}
      <div class="top">
        <h1>{props.title}</h1>
        {props.action}
      </div>
    </>
  );
}

// The two answers that a page offers, each a button or a link: first the
// one that refuses, cancels or goes elsewhere, last the one that confirms
// or goes on, on every page alike, for the eye and for the keyboard. A form
// when one of them is to be sent, to action.
export function Answers(props: {
  readonly action?: string;
  readonly otherwise: Child;
  readonly main: Child;
}) {
  const { action, otherwise, main } = props;
  return action === undefined ? (
    <div class="choice">
      {otherwise}
      {main}
    </div>
  ) : (
    <form class="choice" method="post" action={action}>
      {otherwise}
      {main}
    </form>
  );
}

// One of some things of one kind, as a list shows it.
type Item = {
  // Where it leads, from anywhere on its row or its card. Undefined when
  // nothing is there to see.
  readonly href: string | undefined;
  readonly name: string;
  readonly holds: Message;
  // What of it anyone who has its link opens, if anything is.
  readonly open: Message | undefined;
  // Undefined when nothing was, which holds then tells.
  readonly published:
    | {
        readonly last: Date;
        // Where the pictures of it are, if it has any.
        readonly pictures: readonly string[];
      }
    | undefined;
};

// Whether a page has pictures to show: its things are then a card each, and
// otherwise a row each. Cards with no picture among them would take the room
// of many rows and tell no more.
export const isPictured = (items: readonly Item[]) =>
  items.some(({ published }) => (published?.pictures ?? []).length > 0);

const Name = ({ href, name }: Pick<Item, "href" | "name">) =>
  href === undefined ? <strong>{name}</strong> : <a href={href}>{name}</a>;

// Some things of one kind: of each its name, whether it is public, what is in
// it and the day of its last publication, and what it looks like on a card.
export function Listing(props: {
  readonly language: Language;
  readonly items: readonly Item[];
  // One for all the lists of a page.
  readonly as: "cards" | "rows";
}) {
  const { language } = props;
  const cards = props.as === "cards";
  return (
    <ul class={cards ? "cards" : "list"}>
      {props.items.map(({ href, name, open, holds, published }) => (
        <li>
          <Name href={href} name={name} />
          {open === undefined ? null : (
            <span class="open">{open[language]}</span>
          )}
          {cards ? (
            <span class="picture">
              {published?.pictures.map((src) => (
                // What it shows is a stranger's, and nobody can tell it: the
                // name says what it is of.
                <img src={src} alt="" loading="lazy" decoding="async" />
              ))}
            </span>
          ) : null}
          <span class="holds">{holds[language]}</span>
          {published === undefined ? null : (
            <time datetime={published.last.toISOString()}>
              {/* A card has room for the day alone. */}
              <span class={cards ? "unseen" : undefined}>
                {publishedOn[language]}{" "}
              </span>
              {dayOf(published.last, language)}
            </time>
          )}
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

// A form of one field of text. What is around it says what it is for.
export function FieldForm(props: {
  readonly language: Language;
  readonly action: string;
  readonly field: string;
  readonly label: Message;
  // What the browser takes the field to hold.
  readonly type: "text" | "email";
  readonly longest: number;
  readonly button: Message;
  // Whether something else is what the page is most come to for.
  readonly aside?: true;
  // What the field holds before anything is entered, if anything.
  readonly held?: string;
  // What the field was sent when the form was just refused, and whether
  // that is what was wrong.
  readonly refused:
    | { readonly sent: string; readonly invalid: boolean }
    | undefined;
}) {
  const { language, field, refused } = props;
  return (
    <form class="field" method="post" action={props.action}>
      <label htmlFor={field}>{props.label[language]}</label>
      <input
        id={field}
        name={field}
        type={props.type}
        required
        maxlength={props.longest}
        autocomplete="off"
        value={refused === undefined ? props.held : refused.sent}
        aria-invalid={refused?.invalid === true ? "true" : undefined}
        aria-describedby={refused === undefined ? undefined : "refusal"}
      />
      <button class={props.aside ? "button" : "button main"} type="submit">
        {props.button[language]}
      </button>
    </form>
  );
}

// The pages of a space, for its owner, with the one being read marked.
export function SpaceTabs(props: {
  readonly language: Language;
  readonly space: SpaceSlug;
  readonly current: "prototypes" | "access" | "settings";
}) {
  const { language, current } = props;
  const tabs = [
    { tab: "prototypes", href: spacePath(props.space), name: prototypesTitle },
    { tab: "access", href: spaceAccessPath(props.space), name: accessTitle },
    {
      tab: "settings",
      href: spaceSettingsPath(props.space),
      name: settingsTitle,
    },
  ] as const;
  return (
    <nav class="tabs" aria-label={spaceSections[language]}>
      {tabs.map(({ tab, href, name }) => (
        <a href={href} aria-current={tab === current ? "page" : undefined}>
          {name[language]}
        </a>
      ))}
    </nav>
  );
}
