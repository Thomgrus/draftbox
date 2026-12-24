import { html } from "hono/html";
import type { Child } from "hono/jsx";
import {
  language,
  type Message,
  signOut,
  skipToContent,
  theme,
  themeDark,
  themeLight,
  themeSystem,
} from "../messages.ts";
import type { Language, Theme } from "../preferences.ts";
import { assetPath, HOME, PREFERENCES, SIGN_OUT } from "../routes.ts";

// What every page is set in, whatever it shows.
export type Frame = {
  readonly language: Language;
  // Undefined when the look is the one the system asks for.
  readonly theme: Theme | undefined;
  // Who is signed in, if anyone.
  readonly actor: string | undefined;
  // The address of the page, where a change of preference comes back to.
  readonly path: string;
  // Which files of the pages the browser is to load.
  readonly version: string;
};

function Choice(props: {
  readonly name: string;
  readonly value: string;
  readonly chosen: boolean;
  readonly lang?: Language;
  readonly children: Child;
}) {
  return (
    <button
      type="submit"
      name={props.name}
      value={props.value}
      lang={props.lang}
      aria-pressed={props.chosen ? "true" : "false"}
    >
      {props.children}
    </button>
  );
}

// A whole page: its content under the bar, over the preferences.
export function Layout(props: {
  readonly frame: Frame;
  readonly title: Message;
  readonly children: Child;
}) {
  const { frame } = props;
  const say = (message: Message) => message[frame.language];
  return html`<!DOCTYPE html>${(
    <html lang={frame.language} data-theme={frame.theme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content={frame.theme ?? "light dark"} />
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
            <form class="who" method="post" action={SIGN_OUT}>
              <span>{frame.actor}</span>
              <button type="submit">{say(signOut)}</button>
            </form>
          )}
        </header>
        <main id="main">{props.children}</main>
        <footer>
          <form class="preferences" method="post" action={PREFERENCES}>
            <input type="hidden" name="return" value={frame.path} />
            <fieldset>
              <legend>{say(language)}</legend>
              <Choice
                name="language"
                value="en"
                lang="en"
                chosen={frame.language === "en"}
              >
                English
              </Choice>
              <Choice
                name="language"
                value="fr"
                lang="fr"
                chosen={frame.language === "fr"}
              >
                Français
              </Choice>
            </fieldset>
            <fieldset>
              <legend>{say(theme)}</legend>
              <Choice
                name="theme"
                value="system"
                chosen={frame.theme === undefined}
              >
                {say(themeSystem)}
              </Choice>
              <Choice
                name="theme"
                value="light"
                chosen={frame.theme === "light"}
              >
                {say(themeLight)}
              </Choice>
              <Choice name="theme" value="dark" chosen={frame.theme === "dark"}>
                {say(themeDark)}
              </Choice>
            </fieldset>
          </form>
        </footer>
      </body>
    </html>
  )}`;
}
