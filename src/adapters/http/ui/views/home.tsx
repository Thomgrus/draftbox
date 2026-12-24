import { SIGN_IN } from "../../sign-in.ts";
import {
  homeTitle,
  pitch,
  pitchDetail,
  signedInAs,
  signIn,
} from "../messages.ts";
import { type Frame, Layout } from "./layout.tsx";

// What someone finds at the address of the application: how to sign in,
// or that they have.
export function Home(props: { readonly frame: Frame }) {
  const { actor, language } = props.frame;
  return (
    <Layout frame={props.frame} title={homeTitle}>
      {actor === undefined ? (
        <section class="hero">
          <h1>{pitch[language]}</h1>
          <p>{pitchDetail[language]}</p>
          <a class="button main" href={SIGN_IN}>
            {signIn[language]}
          </a>
        </section>
      ) : (
        <section>
          <h1>{homeTitle[language]}</h1>
          <p>{signedInAs(actor)[language]}</p>
        </section>
      )}
    </Layout>
  );
}
