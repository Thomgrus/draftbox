import { html } from "hono/html";
import type { Child } from "hono/jsx";
import type { Email } from "../../../../domain/email.ts";
import {
  agentsNav,
  language,
  type Message,
  privacyTitle,
  signOut,
  skipToContent,
  theme,
  themeDark,
  themeLight,
  themeSystem,
} from "../messages.ts";
import {
  LANGUAGES,
  type Language,
  LOOKS,
  type Look,
  type Theme,
} from "../preferences.ts";
import {
  AGENTS,
  assetPath,
  HOME,
  PREFERENCES,
  PRIVACY,
  SIGN_OUT,
} from "../routes.ts";

// What every page is set in, whatever it shows.
export type Frame = {
  readonly language: Language;
  // Undefined when the look is the one the system asks for.
  readonly theme: Theme | undefined;
  // Who is signed in, if anyone.
  readonly actor: Email | undefined;
  // The address of the page, where a change of preference comes back to.
  readonly path: string;
  // Which files of the pages the browser is to load.
  readonly version: string;
  // Whether the installation has a page about privacy to link to.
  readonly privacy: boolean;
};

// What each language calls itself.
const LANGUAGE_NAMES = {
  en: "English",
  fr: "Français",
} satisfies Record<Language, string>;

const LOOK_NAMES = {
  system: themeSystem,
  light: themeLight,
  dark: themeDark,
} satisfies Record<Look, Message>;

// One of the choices of a preference: a button that sends it, marked when
// it is the one in use.
function Choice(
  props: {
    readonly chosen: boolean;
    readonly lang?: Language;
    readonly children: Child;
  } & (
    | { readonly name: "language"; readonly value: Language }
    | { readonly name: "theme"; readonly value: Look }
  ),
) {
  return (
    <button
      type="submit"
      name={props.name}
      value={props.value}
      lang={props.lang}
      aria-current={props.chosen ? "true" : undefined}
    >
      {props.children}
    </button>
  );
}

// A whole page: its content under the bar, over the preferences.
export function Layout(props: {
  readonly frame: Frame;
  readonly title: Message;
  // Where the page sends the browser on to by itself, at the application.
  readonly next?: string;
  readonly children: Child;
}) {
  const { frame, next } = props;
  const say = (message: Message) => message[frame.language];
  return html`<!DOCTYPE html>${(
    <html lang={frame.language} data-theme={frame.theme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content={frame.theme ?? "light dark"} />
        {next === undefined ? null : (
          <meta http-equiv="refresh" content={`0; url=${next}`} />
        )}
        <title>{`${say(props.title)} · draftbox`}</title>
        <link rel="stylesheet" href={assetPath(frame.version, "styles.css")} />
        <link
          rel="icon"
          type="image/svg+xml"
          href={assetPath(frame.version, "icon.svg")}
        />
      </head>
      <body>
        <a class="skip" href="#main">
          {say(skipToContent)}
        </a>
        <header class="bar">
          <a class="logo" href={HOME}>
            draft<span>box</span>
          </a>
          {frame.actor === undefined ? null : (
            <>
              <a href={AGENTS}>{say(agentsNav)}</a>
              <form class="who" method="post" action={SIGN_OUT}>
                <span>{frame.actor}</span>
                <button type="submit">{say(signOut)}</button>
              </form>
            </>
          )}
        </header>
        <main id="main">{props.children}</main>
        <footer>
          <form class="preferences" method="post" action={PREFERENCES}>
            <input type="hidden" name="return" value={frame.path} />
            <fieldset>
              <legend>{say(language)}</legend>
              {LANGUAGES.map((code) => (
                <Choice
                  name="language"
                  value={code}
                  lang={code}
                  chosen={frame.language === code}
                >
                  {LANGUAGE_NAMES[code]}
                </Choice>
              ))}
            </fieldset>
            <fieldset>
              <legend>{say(theme)}</legend>
              {LOOKS.map((look) => (
                <Choice
                  name="theme"
                  value={look}
                  chosen={(frame.theme ?? "system") === look}
                >
                  {say(LOOK_NAMES[look])}
                </Choice>
              ))}
            </fieldset>
          </form>
          {frame.privacy ? <a href={PRIVACY}>{say(privacyTitle)}</a> : null}
        </footer>
      </body>
    </html>
  )}`;
}
