import {
  homeAddressed,
  homeOpened,
  homeOpenedPublic,
  homePublished,
  homeScroll,
  homeSite,
  homeTitle,
  pitch,
  pitchDetail,
  pitchDetailPublic,
  signIn,
} from "../messages.ts";
import { SIGN_IN } from "../routes.ts";
import { Folding } from "./folding.tsx";
import { type Frame, Layout } from "./layout.tsx";

// What someone who is not signed in finds at the address of the
// application: what it is, and how to sign in. The scroll folds the sheet of
// a draft into a box, a sentence at each step; home.css does all of it, and
// shows the whole at once where nothing is to move.
export function Home(props: {
  readonly frame: Frame;
  // Whether a prototype may be public here.
  readonly publicLinks: boolean;
}) {
  const { language } = props.frame;
  const [detail, opened] = props.publicLinks
    ? [pitchDetailPublic, homeOpenedPublic]
    : [pitchDetail, homeOpened];
  return (
    <Layout frame={props.frame} title={homeTitle} styles="home.css">
      <div class="story">
        <div class="stage">
          <div class="words">
            <h1>{pitch[language]}</h1>
            <p>{detail[language]}</p>
          </div>
          <a class="button main" href={SIGN_IN}>
            {signIn[language]}
          </a>
          <p class="step published">{homePublished[language]}</p>
          <p class="step addressed">{homeAddressed[language]}</p>
          <p class="step opened">{opened[language]}</p>
          <p class="scroll" aria-hidden="true">
            <span>{homeScroll[language]}</span>
          </p>
          <Folding site={homeSite[language]} />
        </div>
      </div>
    </Layout>
  );
}
