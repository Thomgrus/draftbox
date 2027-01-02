# A prototype open to anyone

The owner of a space makes one of its prototypes public: whoever has its
address opens it, without signing in. A page asks first. Back to private is
one click, and counts from the next request.

## Sub-features

- `public-ask` tells, before the question, what making it public does: the
  link can be passed on, the next versions are public too, with the
  applications that can publish them, what was seen is not taken back.
- `public-open` makes it public, and its page says so, with the day.
- `public-shown` marks it `Public` on the page of its space and counts it on
  the one of the spaces, to whoever sees it there, and names it to its owner
  on the access of the space.
- `public-visit` opens it to who is not signed in, with no cookie.
- `public-unpublished`, `public-no-page` tell such a visitor that nothing
  is published yet, or that the page is not there, and not the name of the
  prototype.
- `public-close` makes it private again, from its page or from the page
  that asks.

## How to get to it (user POV)

- `Open it to anyone who has the link…` on the page of the prototype, under
  `Who can open this prototype`.
- `/spaces/<slug>/prototypes/<id>/public` directly. An agent gives that
  address to the owner too, who signs in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on the page of a prototype
`Landing page`. `dev/stack.ts` sets `DRAFTBOX_PUBLIC_LINKS`, without which
neither the link nor the page is there.

- Ask: that link leads to a page headed `Make Landing page public?`, with
  the address. Once an agent was allowed to publish for `OWNER`, it is in
  the list, with the address it is described at. `Cancel` comes back.
- Open: `getByRole("button", { name: "Make public" })`. The page of the
  prototype comes back at `#open-to`, and reads `Anyone who has the link
  can open it, without signing in, since <day>.`
- Shown: its row, or its card, reads `Public` after its name on the page of
  the space, and that of the space `1 public` at `/`. `Access` reads
  `Anyone who has the link can open Landing page.`, where the name leads to
  the page of the prototype.
- Visit: the address of the site, in a browser where nobody is signed in.
  It answers 200 and the browser holds no cookie.
- Unpublished: the same before any version, which leads to `/visits/<id>`,
  headed `Nothing is published yet`.
- No page: a path with no file. `No page to show here`, and `Open the
  prototype` leads to its first page.
- Close: `getByRole("button", { name: "Back to private" })`. The page reads
  `Nobody but you can open it.`, and the visitor who reloads is asked to
  sign in.

## Gotchas

- `OWNER` may have allowed applications in another drive: revoke them
  before a proof that none is named.
- Where public links are switched off, a prototype that was made public is
  private: its page says so, and nothing else tells of it.
