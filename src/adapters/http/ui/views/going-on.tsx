import { agentGoingOnDetail, agentGoingOnTitle, goOn } from "../messages.ts";
import { type Frame, Layout } from "./layout.tsx";

// What a form is answered with when what comes next ends at another
// origin. Some browsers hold a form to the policy of its page, which names
// this host alone, wherever its answer redirects them, the client of an
// agent or the identity provider, and would leave the person where they
// were with no word of it. What this page sends them to is no part of the
// form any more. next is an address of the application.
export function GoingOnPage(props: {
  readonly frame: Frame;
  readonly next: string;
}) {
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={agentGoingOnTitle} next={props.next}>
      <section class="hero">
        <h1>{agentGoingOnTitle[language]}</h1>
        <p>{agentGoingOnDetail[language]}</p>
        <a class="button" href={props.next}>
          {goOn[language]}
        </a>
      </section>
    </Layout>
  );
}
