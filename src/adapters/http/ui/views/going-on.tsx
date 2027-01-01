import {
  goingOnDetail,
  goingOnTitle,
  goOn,
  openApplication,
  openApplicationDetail,
  openApplicationTitle,
} from "../messages.ts";
import { type Frame, Layout } from "./layout.tsx";

// The pages that a form is answered with when what comes next may end at
// another origin. Some browsers hold a form to the policy of its page,
// which names this host alone, wherever its answer redirects them, the
// client of an agent or the identity provider, and would leave the person
// where they were with no word of it. What these pages send them to is no
// part of the form any more. next is an address of the application.

// Goes on by itself. What comes next may work once: the link, for a browser
// that does not go on, shows only after a time, so that nobody follows it
// while the browser is on its way.
export function GoingOnPage(props: {
  readonly frame: Frame;
  readonly next: string;
}) {
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={goingOnTitle} next={props.next}>
      <section class="hero">
        <h1>{goingOnTitle[language]}</h1>
        <div class="late">
          <p>{goingOnDetail[language]}</p>
          <a class="button main" href={props.next}>
            {goOn[language]}
          </a>
        </div>
      </section>
    </Layout>
  );
}

// Goes on when asked to, where what comes next has the browser open an
// application: some do so only for someone who just clicked, and this page
// is what they still see afterwards.
export function OpenApplicationPage(props: {
  readonly frame: Frame;
  readonly next: string;
}) {
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={openApplicationTitle}>
      <section class="hero">
        <h1>{openApplicationTitle[language]}</h1>
        <p>{openApplicationDetail[language]}</p>
        <a class="button main" href={props.next}>
          {openApplication[language]}
        </a>
      </section>
    </Layout>
  );
}
