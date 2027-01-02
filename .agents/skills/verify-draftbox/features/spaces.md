# The spaces of someone

The home page of someone signed in lists the spaces they own and those
shared with them, the last published in first, each with how many prototypes
they can view in it and the day of the last publication, and leads who may to
where one is created. Once a prototype they can view has a picture, each space
is a card, with up to three pictures of what was published last in it.

## Sub-features

- `spaces-empty` says there is no space yet, to who may create one.
- `spaces-create` creates a space from a page of its own, and opens it.
- `spaces-refused` says what to enter when the name is not one.
- `spaces-shared` lists apart the spaces of others, counting only what the
  person can view in them, and never tells who shared them.
- `spaces-pictures` shows what was published last in each space, and to a
  guest only what they can view.
- `spaces-public` counts in each space the public prototypes the person can
  view: see [A prototype open to anyone](./public-link.md).
- `spaces-nothing` tells who may not create spaces, and was let into none,
  what to do and which address they signed in with.

## How to get to it (user POV)

- `/`, once signed in.
- The `Spaces` link at the top of every page, once signed in, marked on the
  pages of the spaces.
- The `All spaces` link of any page of a space.
- `Create a space` there leads to `/spaces/new`, also when it is asked for
  directly, signing in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, who alone may create spaces.

- Create: `getByRole("link", { name: "Create a space" })`, then
  `getByLabel("Name").fill("Clients")` and
  `getByRole("button", { name: "Create the space" })`. The page of the
  space opens, at `/spaces/<slug>`, with the name as its heading.
- Refused: fill the name with spaces, or with a character that shows
  nothing such as U+200B, and press Enter. The page of the form comes back,
  its title starts with `Error:`, the region `There is a problem` has the
  focus and says `Enter a name for the space.`, and the field has
  `aria-invalid="true"`.
- Listed: back at `/`, a link has the name of the space. Its row says
  `Empty`, then `1 prototype, nothing published` once one is added, then
  `1 prototype` and the day once it is published.
- Shared: let `guest@example.com` into a space (see the access), sign in as
  them in a new context. `Shared with me` lists the space. Shared one of
  its prototypes alone instead, they read `1 prototype`, whatever else the
  space holds.
- Pictures: publish in the spaces, then `takePictures(PORT)`. Each
  `listitem` has an `img` for each of up to three prototypes, whose
  `naturalWidth` is 640. A guest let into one prototype has its picture
  alone.
- Nothing: signed in as someone nothing is shared with, the page names
  their address and has neither `My spaces` nor `Create a space`.

## Gotchas

- An owner may own 50 spaces: a run that creates more is refused.
- A page with no picture at all is made of rows, and one with a single
  picture is made of cards, both lists alike.
- A version just published has no picture until the next ones are taken: the
  card of its space passes over its prototype until then.
- On a phone screen each date is under its name; on a desktop it is beside.
- A row or a card opens from anywhere on it: click the list item, since the link
  covers what is around it.
