# The page of a prototype

The owner of a space finds, on the page of one of its prototypes, the form
that publishes a version from a folder, the address of its site, who can
open it, how to share it alone with someone or take that back, its
versions, and the way to delete it.

## Sub-features

- `prototype-first` puts the form first while there is no version, and says
  that the address has nothing to show: no link opens it.
- `prototype-address` shows the address of the site, selected whole by one
  click, a button that copies it and says so, and a link that opens it.
- `prototype-publish` publishes the folder someone chooses as the next
  version: the page comes back and says which version is online. Once there
  is a version, a button beside the title unfolds the form.
- `prototype-publish-unchanged` says that nothing changed when the folder is
  the version online, which makes no version.
- `prototype-publish-refused` says why a folder is not taken, before
  anything is sent.
- `prototype-publish-cancel` shows where a publication is while it runs,
  and cancels it.
- `prototype-publish-waiting` says that the application is removing files
  the version needs and that it waits to ask again, then publishes.
- `prototype-publish-no-script` says what publishing takes, with nothing
  to press, on a page read with no script.
- `prototype-versions` lists the latest three versions, the newest first,
  with the day and the size of each, and unfolds the earlier ones, over how
  many a prototype keeps and that publishing one more removes the oldest.
- `prototype-viewers` lists who it is shared with on its own, or says
  nobody can open it, and how many see the whole space, with a link to the
  access of the space.
- `prototype-open-to` says whom it opens to, and leads to what makes it
  public: see [A prototype open to anyone](./public-link.md).
- `prototype-share` shares it alone with someone by their e-mail address,
  says so once where it is done, and that draftbox sends no e-mail, with
  the address to send.
- `prototype-share-refused` refuses what is no address, and the owner's
  own.
- `prototype-unshare` takes a share back, and says so once.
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
  to a page headed `Landing page`, under a link with the name of the space.
- First: the form, then the address, under which
  `No version is published yet: this address has nothing to show.`
- Address: the text `https://<id>.prototypes.localhost:9543/`. One click
  on it selects it whole. `getByRole("button", { name: "Copy the address" })`
  says `Address copied.` beside it. Once there is a version, a link
  `Open Landing page` leads there.
- Publish: once there is a version, `unfold(page)` of `e2e/publishing.ts`
  presses `Publish a version`. Then
  `getByLabel("Folder of the site").setInputFiles(<directory>)`,
  a directory with an `index.html` at its root, then
  `getByRole("button", { name: "Publish" })`. The page comes back at
  `#version-<number>`, with the focus on `getByRole("region")`, which reads
  `Version <number> is online.` `folderOf` of `e2e/publishing.ts` makes
  the directory.
- Unchanged: the same folder again. The status of the form reads
  `Nothing changed: the version online already has these very files.`
- Refused: a directory with no `index.html`. `getByRole("alert")` reads
  `The folder has no index.html file at its root.`, the field is marked
  invalid, and no version is added.
- Cancel: hold the uploads with `page.route` on the address of the
  storage, as `drives/prototype.spec.ts` does.
  `locator("#publish").getByRole("status")` reads `Sending the files…`
  beside a progress bar, and `getByRole("button", { name: "Cancel" })` has
  it read `Publication cancelled: no version was published.`
- Waiting: answer the first `POST` to `/versions/prepare` with the
  API's own problem, `{"status":503,"code":"removal-under-way"}` as
  `application/problem+json`, and hold the second until the capture, as
  `drives/prototype.spec.ts` does. The status reads
  `The application is removing files that this version needs. Waiting to
  ask it again…` beside a bar with no end; let go, the version is
  published.
- Versions: `locator("#versions").getByRole("listitem")`, each with
  `Version <number>`, its day and its size. With more than three,
  `See the earlier version` or `See the <count> earlier versions` unfolds
  the others.
- Viewers: `Nobody but you can open it.`, or `Only you and the people
  invited can open it.` over each address in a list. When
  someone sees the whole space, a sentence tells how many do, with a link
  `Access to the space`.
- Share: `getByLabel("E-mail address").fill("guest@example.com")`, then
  `getByRole("button", { name: "Give access" })`. A button named
  `Remove guest@example.com from Landing page` appears, under
  `getByRole("region")`, which has the focus and reads
  `guest@example.com can open this prototype.`, with the address and the
  button that copies it. Read again, the page says it no more. The access
  of the space lists the address under a link `Landing page`.
  An agent can prepare it too: see
  [An access that an agent proposes](./proposed-access.md).
- Refused: `owner@example.com`, or `guest@example`, which a browser lets
  through. Same proof as a refused space, on the field `E-mail address`.
- Unshare: press that button. The line is gone, here and on the access of
  the space, and the region reads
  `guest@example.com can no longer open this prototype.`
- Delete: `getByRole("link", { name: "Delete the prototype" })` leads to
  the question, whose `Cancel` comes back to this page.

## Gotchas

- The form is hidden until the script of the page runs: a page read with
  no script says what publishing takes instead. Wait for the field to be
  visible before choosing a folder.
- To see the page with no script, read it in a context made with
  `javaScriptEnabled: false` and the `storageState` of the signed-in one.
- After a publication the page is got again: wait for what it says of the
  version, not for a navigation. The form is folded again, and its field
  holds no folder.
- What was just done to an access is carried by a cookie for a minute: a
  page read later says nothing of it.
- `page.unroute` takes off a route only when given the very pattern that
  `page.route` was: keep a regular expression in a constant.
- Files and folders whose name starts with a dot are left out of what is
  published, and do not count.
- Someone the space or the prototype is shared with finds `Page not found`
  here: the page is the owner's.
