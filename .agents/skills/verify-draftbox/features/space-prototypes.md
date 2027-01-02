# The prototypes of a space

The page of a space lists the prototypes someone can view in it, the last
published first, each with its latest version and the day it was published, or
`Nothing published`. Once one of them has a picture, each is a card, and a row
until then. For a guest, it leads to the site once something is published
there. For the owner, it leads to the page of the prototype, and the page
leads to where one is added.

## Sub-features

- `prototypes-empty` says the space has no prototype yet.
- `prototypes-add` adds a prototype under a name from a page of its own,
  and opens the page of the prototype.
- `prototypes-refused` says what to enter when the name is not one.
- `prototypes-guest` shows a guest the list, each name a link to the
  site, or no link while nothing is published, with no tabs and no way to
  add one.
- `prototypes-pictures` shows what the latest version of each looks like.
- `prototypes-public` marks those that are public, to guests too: see [A
  prototype open to anyone](./public-link.md).
- `prototypes-delete` asks the owner before it deletes a prototype for good.

## How to get to it (user POV)

- A link of the list of spaces at `/`.
- The `Prototypes` tab of the other pages of a space.
- `/spaces/<slug>` directly, signing in on the way.
- `Add a prototype` there leads the owner to
  `/spaces/<slug>/prototypes/new`.
- The `Delete the prototype` link of the page of a prototype, which leads
  to `/spaces/<slug>/prototypes/<id>/deletion`. An agent gives that address
  to the owner too, who signs in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on the page of a space they created.

- Add: `getByRole("link", { name: "Add a prototype" })`, then
  `getByLabel("Name").fill("Landing page")` and
  `getByRole("button", { name: "Add the prototype" })`. The page of the
  prototype opens. Back on the space, its row says `Nothing published`, and
  `Version 1` with the day once it is published. A click anywhere on the row
  opens its page.
- Refused: a name of spaces, or one that shows nothing. Same proof as a
  refused space, on the field `Name`.
- Guest: signed in as someone the space is shared with, the page has the
  list, its links to `https://<id>.prototypes.localhost:9543/`, no link for
  a prototype with nothing published, no `Add a prototype` and no `Sections
  of the space` navigation.
- Pictures: publish, then `takePictures(PORT)`. The `img` of each card has a
  `naturalWidth` of 640. It comes from `/spaces/<slug>/prototypes/<id>/preview`,
  which answers 404 and nothing else to who may not see it. Publish again on
  one: its card comes first and has no `img`, for its picture is of the
  version before.
- Delete: from the page of the prototype, `getByRole("link", { name:
  "Delete the prototype" })` leads to a page headed `Delete Landing page?`
  that names the address of the site. `Cancel` goes back to the page of the
  prototype. `getByRole("button", { name: "Delete the prototype" })` goes
  back to the space without it, and the address of its deletion answers
  `Page not found`.

## Gotchas

- The files of a deleted prototype stay in the storage until
  `mise run sweep` runs; nobody reads them meanwhile.
- A prototype just added has no version: its site leads to a page that says
  so (see `refused-visit.md`) until one is published from its page (see
  `prototype.md`), which is why a guest gets no link to it.
