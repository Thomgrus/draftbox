import { backHome, type Message } from "../messages.ts";
import { HOME } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// A page that tells what could not be shown or done, and the way back.
export function Problem(props: {
  readonly frame: Frame;
  readonly title: Message;
  readonly detail: Message;
}) {
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={props.title}>
      <section class="hero">
        <h1>{props.title[language]}</h1>
        <p>{props.detail[language]}</p>
        <a class="button" href={HOME}>
          {backHome[language]}
        </a>
      </section>
    </Layout>
  );
}
