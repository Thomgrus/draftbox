# The prototypes of a space

The page of a space lists the prototypes someone can view in it, each a
link to its site, and lets its owner add one. For the owner, each label
leads to the page of the prototype, beside a link `Open` to its site.

## Sub-features

- `prototypes-empty` says the space has no prototype yet.
- `prototypes-add` adds a prototype under a label.
- `prototypes-refused` says what to enter when the label is not one.
- `prototypes-guest` shows a guest the list, each label a link to the
  site, with no form, no tabs and no `Open` link.
- `prototypes-delete` asks the owner before it deletes a prototype for good.

## How to get to it (user POV)

- A link of the list of spaces at `/`.
- The `Prototypes` tab of the other pages of a space.
- `/spaces/<slug>` directly, signing in on the way.
- The `Delete the prototype` link of the page of a prototype, which leads
  to `/spaces/<slug>/prototypes/<id>/deletion`. An agent gives that address
  to the owner too, who signs in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on the page of a space they created.

- Add: `getByLabel("Label").fill("Landing page")`, then
  `getByRole("button", { name: "Add the prototype" })`. A link named
  exactly `Landing page` leads to the page of the prototype, and a link
  `Open Landing page` to `https://<id>.prototypes.localhost:9543/`.
- Refused: a label of spaces, or one that shows nothing. Same proof as a refused space, on the field
  `Label`.
- Guest: signed in as someone the space is shared with, the page has the
  list, its links to the sites, no `Label` field, no `Sections of the
  space` navigation and no `Open` link.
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
  `prototype.md`).
