# The page of a prototype

The owner of a space finds, on the page of one of its prototypes, the
address of its site, its versions, who it is shared with on its own, how
to share it alone with someone or take that back, and the way to delete
it.

## Sub-features

- `prototype-address` shows the address of the site, selected whole by one
  click, and a link that opens it.
- `prototype-versions-empty` says no version is published yet.
- `prototype-versions` lists the versions, the newest first, with the day,
  the number of files and the size of each, and says under the list how
  many a prototype keeps and that publishing one more removes the oldest.
- `prototype-viewers` lists who it is shared with on its own, or says
  nobody, and links to the access of the space.
- `prototype-share` shares it alone with someone by their e-mail address,
  and says that draftbox sends no e-mail.
- `prototype-share-refused` refuses what is no address, and the owner's
  own.
- `prototype-unshare` takes a share back.
- `prototype-delete` leads to the question before it is deleted, whose way
  back comes to this page.

## How to get to it (user POV)

- The label of a prototype on the page of its space, a link for its owner
  alone.
- `/spaces/<slug>/prototypes/<id>` directly, signing in on the way.
- The way back and `Cancel` of the question before deleting it.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, on the page of a space they created,
with a prototype `Landing page`.

- Reach: `getByRole("link", { name: "Landing page", exact: true })` leads
  to a page headed `Landing page`, with a link `Back to <space>`.
- Address: the text `https://<id>.prototypes.localhost:9543/` and a link
  `Open the prototype` to it. One click on the text selects it whole.
- Versions, empty: `No version is published yet.`
- Versions: after a publication, a table with the columns `Version`,
  `Published`, `Files` and `Size`, and a row per version, then
  `A prototype keeps its latest 50 versions. Publishing a new one then
  removes the oldest.`
- Viewers: `It is shared with nobody on its own.`, or each address in a
  list; a link `Manage access` leads to the access of the space.
- Share: `getByLabel("E-mail address").fill("guest@example.com")`, then
  `getByRole("button", { name: "Give access" })`. A button named
  `Remove guest@example.com from Landing page` appears, and the access of
  the space lists the address under a link `Landing page`.
- Refused: `owner@example.com`, or `guest@example`, which a browser lets
  through. Same proof as a refused space, on the field `E-mail address`.
- Unshare: press that button. The line is gone, here and on the access of
  the space.
- Delete: `getByRole("link", { name: "Delete the prototype" })` leads to
  the question, whose `Cancel` comes back to this page.

## Gotchas

- Only the API publishes a version today: for `prototype-versions`,
  publish with `POST /api/prototypes/<id>/versions/prepare`, an upload of
  each missing file and `POST /api/prototypes/<id>/versions`, with the
  header `origin` of the application. That is setup, not proof.
- Someone the space or the prototype is shared with finds `Page not found`
  here: the page is the owner's.
