# The home page

What someone who is not signed in finds first: what draftbox is, and how to
sign in. The scroll folds a flat sheet that says `draft` into a box that says
`b`, `o` and `x`, which opens and lets a small site out, a sentence at each
step. Without motion, all of it is there at once.

## Sub-features

- `home-folds` reads the sentences one after the other as the page scrolls.
- `home-still` reads them together, under the box once open.
- `home-settings` says that a prototype may open to anyone who has its link
  only where the installation lets it.

## How to get to it (user POV)

- `/`, with no session. Once signed in, it is the spaces of someone.
- The name `draftbox` at the head of every page, once signed out.

## Driving it with Playwright

Preconditions: nobody is signed in.

- Folds: `scrollTo(page, part)` from `e2e/home.ts`, from 0 to 1. `Publish
  the folder` is read near 0.2, `The site has an address` near 0.5 and `It
  opens to the people` from 0.7 on. The `Sign in` link stays in view.
- Still: `page.emulateMedia({ reducedMotion: "reduce" })`. The sentences are
  under the button, and the foot of the page comes right after.
- Settings: `tests/adapters/http/ui/pages.test.ts` has both. The installation
  of a drive lets a prototype be public.

## Gotchas

- `capture` takes the whole page, and the drawing is in one screen of it:
  give it `"screen"` here.
- The letters of the sheet draw themselves for two seconds as the page opens.
- A short screen shows the still page, unless it is wide: `scrollTo` waits for
  a motion that is not there, and fails.
- The WebKit of Playwright draws no depth: it shows the floor of the box and
  nothing that stands. Safari has to be looked at on a device.
- `styles.css` is for every page, `home.css` for this one alone.
