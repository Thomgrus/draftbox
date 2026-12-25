# The prototypes of a space

The page of a space lists the prototypes someone can view in it, each a
link to its site, and lets its owner add one.

## Sub-features

- `prototypes-empty` says the space has no prototype yet.
- `prototypes-add` adds a prototype under a label.
- `prototypes-refused` says what to enter when the label is not one.
- `prototypes-guest` shows a guest the list, with no form and no tabs.

## How to get to it (user POV)

- A link of the list of spaces at `/`.
- The `Prototypes` tab of the other pages of a space.
- `/spaces/<slug>` directly, signing in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on the page of a space they created.

- Add: `getByLabel("Label").fill("Landing page")`, then
  `getByRole("button", { name: "Add the prototype" })`. A link named
  `Landing page` leads to `https://<id>.prototypes.localhost:9543/`.
- Refused: a label of spaces. Same proof as a refused space, on the field
  `Label`.
- Guest: signed in as someone the space is shared with, the page has the
  list, no `Label` field and no `Sections of the space` navigation.

## Gotchas

- A prototype just added has no version: its site answers not found until
  one is published, which only the API does today.
