import { homeTitle, pitch, pitchDetail, signIn } from "../messages.ts";
import { SIGN_IN } from "../routes.ts";
import { type Frame, Layout } from "./layout.tsx";

// What someone who is not signed in finds at the address of the
// application: what it is, and how to sign in.
export function Home(props: { readonly frame: Frame }) {
  const { language } = props.frame;
  return (
    <Layout frame={props.frame} title={homeTitle}>
      <section class="hero">
        <h1>{pitch[language]}</h1>
        <p>{pitchDetail[language]}</p>
        <a class="button main" href={SIGN_IN}>
          {signIn[language]}
        </a>
      </section>
    </Layout>
  );
}
