# The settings of a space

The owner of a space gives it another name, or deletes it.

## Sub-features

- `settings-rename` renames the space.
- `settings-refused` says what to enter when the name is not one.
- `settings-delete` asks the owner before it deletes the space for good,
  with its prototypes and who views it.

## How to get to it (user POV)

- The `Settings` tab of a space, shown to its owner alone.
- `/spaces/<slug>/settings` directly.
- The `Delete the space` link of the settings, which leads to
  `/spaces/<slug>/deletion`. An agent gives that address to the owner too,
  who signs in on the way.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on a space they created.

- Rename: the field `Name` holds the name the space has. Fill it with
  another and press `getByRole("button", { name: "Rename" })`. The heading
  of the page is the new name, and so is the link at `/`.
- Refused: a name of spaces, or one that shows nothing. The heading keeps the name the space has.
- Delete: `getByRole("link", { name: "Delete the space" })` leads to a page
  headed `Delete the space <name>?` that says how many prototypes go with
  it. `Cancel` goes back to the settings.
  `getByRole("button", { name: "Delete the space" })` goes to `/`, which no
  longer lists the space, and its address answers `Page not found`.

## Gotchas

- Anyone but the owner finds `Page not found` there, whatever they send.
- The files of the prototypes of a deleted space stay in the storage until
  `mise run sweep` runs; nobody reads them meanwhile.
