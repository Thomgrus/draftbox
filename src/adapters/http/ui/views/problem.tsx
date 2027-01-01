import { backHome, type Message, tryAgain } from "../messages.ts";
import { HOME } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// A page that tells what could not be shown or done, and the way on: back
// home, unless the same page is worth asking for again.
export function Problem(props: {
  readonly frame: Frame;
  readonly title: Message;
  readonly detail: Message;
  readonly again?: string | undefined;
}) {
  const { again } = props;
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={props.title}>
      <section class="hero">
        <h1>{props.title[language]}</h1>
        <p>{props.detail[language]}</p>
        <a class="button" href={again ?? HOME}>
          {(again === undefined ? backHome : tryAgain)[language]}
        </a>
      </section>
    </Layout>
  );
}
