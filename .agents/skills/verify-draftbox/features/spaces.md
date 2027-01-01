# The spaces of someone

The home page of someone signed in lists the spaces they own and those
shared with them, and lets who may create one.

## Sub-features

- `spaces-empty` says there is no space yet.
- `spaces-create` creates a space and opens its page.
- `spaces-refused` says what to enter when the name is not one.
- `spaces-shared` lists apart the spaces of others.
- `spaces-no-form` shows no form to who may not create spaces.

## How to get to it (user POV)

- `/`, once signed in.
- The `Spaces` link at the top of every page, once signed in, marked on the
  pages of the spaces.
- The `All spaces` link of any page of a space.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, who alone may create spaces.

- Create: `getByLabel("Name").fill("Clients")`, then
  `getByRole("button", { name: "Create the space" })`. The page of the
  space opens, at `/spaces/<slug>`, with the name as its heading.
- Refused: fill the name with spaces, or with a character that shows
  nothing such as U+200B, and press Enter. The title starts with
  `Error:`, the region `There is a problem` has the focus and the field has
  `aria-invalid="true"`.
- Listed: back at `/`, a link has the name of the space, with the day it
  was created.
- Shared: let `guest@example.com` into a space (see the access), sign in as
  them in a new context. `Shared with me` lists the space.
- No form: signed in as anyone but `OWNER`, the page has no `Name` field.

## Gotchas

- An owner may own 50 spaces: a run that creates more is refused.
- On a phone screen each date is under its name; on a desktop it is beside.
- A row with one link opens from anywhere on it: click the list item, since
  the link covers its date.
