# An address that opens nothing

Someone follows the address of a prototype and cannot open it, or does not
get through signing in. A page of draftbox tells them why, as far as they
may know, and what to do next. Who may not view the prototype is told the
same whether or not it exists.

## Sub-features

- `visit-wrong-account` names the account in use, says that the link leads
  nowhere or is shared with another address, and offers to change account
  and to see one's spaces.
- `visit-change-account` has the identity provider ask which account, even
  when it knows someone, then opens the prototype.
- `visit-unpublished` tells who may view it that it has no version yet.
- `visit-no-page` tells who may view it that the page is not there, and
  leads to its first page.
- `visit-signed-out` offers to sign in.
- `sign-in-unfinished` says what to check after a sign-in that was
  declined, that took too long, or whose cookies the browser did not keep.
- `visit-failed` says that something broke and offers to try again.

## How to get to it (user POV)

- `https://<id>.prototypes.localhost:9543/`, or any path of it, which sends
  who cannot open it to `/visits/<id>`.
- `/visits/<id>/site` leads back to that address: it is where changing
  account ends, and is no page.
- `Cancel` at the identity provider, which leads to `/sign-in/unfinished`.
- An error on the way, which leads to `/failed`.

## Driving it with Playwright

Preconditions: a prototype of `OWNER`, `Landing page`, shared with
`right@example.com`, and a browser where nobody is signed in.

- Wrong account: go to the site, then `prove(page, "wrong@example.com")`.
  The page is headed `Nothing to open here with this account` and names
  `wrong@example.com`. The address of a prototype that does not exist,
  such as `https://p1aaaaaaaaaa.prototypes.localhost:9543/`, leads to the
  same page.
- Change account: `getByRole("link", { name: "Change account" })`, then
  `prove(page, "right@example.com")`. The address is the one of the site.
- Unpublished: as `OWNER`, before any version. `Nothing is published yet`,
  with the label of the prototype.
- No page: as someone who may view it, a path with no file. `No page to
  show here`, and `Open the prototype` leads to its first page.
- Signed out: `/visits/<id>` with no session. `Sign in to open this link`.
- Unfinished: go to the site, then `getByRole("link", { name: "[ Cancel ]"
  })` at the identity provider. `Sign-in did not finish`, and `Try again`
  leads back to the identity provider, then to the site. After a change of
  account that was given up, it asks which account again.

## Gotchas

- Only a browser that says it visits is led to these pages: `page.request`
  gets a bare 404 or 401 at the address of a prototype.
- The identity provider of this machine has no choice of account: it asks
  anew who signs in. Google shows its list of accounts.
- After a change of account the prototype opens at its first page, whatever
  page was asked for at first.
