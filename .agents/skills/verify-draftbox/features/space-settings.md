# The settings of a space

The owner of a space gives it another name.

## Sub-features

- `settings-rename` renames the space.
- `settings-refused` says what to enter when the name is not one.

## How to get to it (user POV)

- The `Settings` tab of a space, shown to its owner alone.
- `/spaces/<slug>/settings` directly.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on a space they created.

- Rename: the field `Name` holds the name the space has. Fill it with
  another and press `getByRole("button", { name: "Rename" })`. The heading
  of the page is the new name, and so is the link at `/`.
- Refused: a name of spaces. The heading keeps the name the space has.

## Gotchas

- Anyone but the owner finds `Page not found` there, whatever they send.
