# The access of a space

The owner of a space lets someone into the whole space by their e-mail
address, sees who was, takes that back, and sees which prototypes are
public or were shared on their own. A share of one prototype is given and
taken back on the page of the prototype.

## Sub-features

- `access-empty` says nobody else sees the space.
- `access-give` lets someone into the whole space, and says so once, with
  the address of the space to send.
- `access-refused` refuses what is no address, and the owner's own.
- `access-remove` takes an access back, and says so once.
- `access-public` names those that are public: see [A prototype open to
  anyone](./public-link.md).
- `access-shares` lists the prototypes shared on their own, each a link
  to its page.

## How to get to it (user POV)

- The `Access` tab of a space, shown to its owner alone.
- `/spaces/<slug>/access` directly.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on a space they created.

- Give: `getByLabel("E-mail address").fill("guest@example.com")`, then
  `getByRole("button", { name: "Give access" })`. A button named
  `Remove guest@example.com from the whole space` appears, and
  `getByRole("region")`, which has the focus, starts with
  `guest@example.com sees the whole space.` Read again, the page says it
  no more.
- Refused: `guest@example`, which a browser lets through, or
  `owner@example.com`. Same proof as a refused space, on the field
  `E-mail address`.
- Remove: press that button. The line is gone, and the guest, in a context
  of their own, finds `Page not found` at the address of the space.
- Shares: share a prototype from its page (see `prototype.md`). It shows
  here under a heading that is a link with its label, followed by the
  addresses, with no button.
