# The access of a space

The owner of a space sees who views all of it and which prototypes were
shared on their own, takes an access back, and lets someone into the whole
space by their e-mail address.

## Sub-features

- `access-empty` says nobody else views the space.
- `access-give` lets someone into the whole space.
- `access-refused` refuses what is no address, and the owner's own.
- `access-remove` takes an access back.
- `access-shares` lists the prototypes shared on their own.

## How to get to it (user POV)

- The `Access` tab of a space, shown to its owner alone.
- `/spaces/<slug>/access` directly.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on a space they created.

- Give: `getByLabel("E-mail address").fill("guest@example.com")`, then
  `getByRole("button", { name: "Give access" })`. A button named
  `Remove guest@example.com from the whole space` appears.
- Refused: `guest@example`, which a browser lets through, or
  `owner@example.com`. Same proof as a refused space, on the field
  `E-mail address`.
- Remove: press that button. The line is gone, and the guest, in a context
  of their own, finds `Page not found` at the address of the space.
- Shares: a prototype shared on its own shows under a heading with its
  label, with a button `Remove <address> from <label>`.

## Gotchas

- No page shares a single prototype yet: for `access-shares`, share it with
  `PUT /api/spaces/<slug>/prototypes/<id>/viewers/<address>`, with the
  header `origin` of the application. That request is setup, not proof.
