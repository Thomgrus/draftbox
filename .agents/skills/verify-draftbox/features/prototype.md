# The page of a prototype

The owner of a space finds, on the page of one of its prototypes, the
address of its site, the form that publishes a version from a folder, its
versions, who it is shared with on its own, how to share it alone with
someone or take that back, and the way to delete it.

## Sub-features

- `prototype-address` shows the address of the site, selected whole by one
  click, and a link that opens it.
- `prototype-publish` publishes the folder someone chooses as the next
  version: the page comes back at the form, with the version listed.
- `prototype-publish-refused` says why a folder is not taken, before
  anything is sent.
- `prototype-publish-cancel` shows where a publication is while it runs,
  and cancels it.
- `prototype-publish-waiting` says that the application is removing files
  the version needs and that it waits to ask again, then publishes.
- `prototype-publish-no-script` says what publishing takes, with nothing
  to press, on a page read with no script.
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
- Publish: `getByLabel("Folder of the site").setInputFiles(<directory>)`,
  a directory with an `index.html` at its root, then
  `getByRole("button", { name: "Publish" })`. The page reloads at
  `#publish` with one more row. `folderOf` of `e2e/publishing.ts` makes
  the directory.
- Refused: a directory with no `index.html`. `getByRole("alert")` reads
  `The folder has no index.html file at its root.`, the field is marked
  invalid, and no row is added.
- Cancel: hold the uploads with `page.route` on the address of the
  storage, as `drives/prototype.spec.ts` does. `getByRole("status")`
  reads `Sending the files…` beside a progress bar, and
  `getByRole("button", { name: "Cancel" })` ends on
  `Publication cancelled: no version was published.`
- Waiting: answer the first `POST` to `/versions/prepare` with the
  API's own problem, `{"status":503,"code":"removal-under-way"}` as
  `application/problem+json`, and hold the second until the capture, as
  `drives/prototype.spec.ts` does. `getByRole("status")` reads
  `The application is removing files that this version needs. Waiting to
  ask it again…` beside a bar with no end; let go, the version is
  published.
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

- The form is hidden until the script of the page runs: a page read with
  no script says what publishing takes instead. Wait for the field to be
  visible before choosing a folder.
- To see the page with no script, read it in a context made with
  `javaScriptEnabled: false` and the `storageState` of the signed-in one.
- After a publication the page is got again at `#publish`: wait for the
  rows of the table, not for a navigation.
- `page.unroute` takes off a route only when given the very pattern that
  `page.route` was: keep a regular expression in a constant.
- Files and folders whose name starts with a dot are left out of what is
  published, and do not count.
- Someone the space or the prototype is shared with finds `Page not found`
  here: the page is the owner's.
