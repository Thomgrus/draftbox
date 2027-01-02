---
name: verify-draftbox
description: Drive the pages of draftbox in a real browser the way someone would, on a desktop and a phone screen, and keep screenshots and accessibility snapshots as proof. Use after a change to a page, a form, the styles or signing in, and before saying that a change to what people see works.
---

# Verify draftbox in a browser

draftbox is a web application of server-rendered pages and forms, with no
script but on the page of a prototype, whose form publishes a folder from
the browser. A drive is a Playwright file that does what someone would do and
captures what they would see. The JSON API under `/api` and the sites of the
prototypes are other surfaces: `e2e/sharing.spec.ts` drives them.

## Launch

```
mise run verify
```

It builds the application, starts all of it as `mise run dev` does (Postgres,
storage, identity provider) at `https://draftbox.localhost:9543` on data of
its own in `.dev/verify`, emptied at each run, waits until `/api/session`
answers, runs every drive on a desktop and a phone screen, and stops it all.
One drive, one screen:

```
mise run verify -- .dev/drives/mine.spec.ts --project=phone
```

Ports 9543 to 9546 are fixed: one run at a time on a machine. `mise run dev`
(8443) and `mise run e2e` (9443) can run beside it.

## Doctor

```
ss -ltn | grep -E ':954[3-6]\b' || echo free
```

`free` means a run can start. A line means another run holds the ports, or
one did not stop: a run never joins an application it did not start, and
fails with "already used" instead.

## Drive

Write the drive of a change in `.dev/drives/<name>.spec.ts`, which git
ignores. Keep it in `drives/` here only when it proves a feature of the map.
`drives/space.spec.ts` is the pattern:

- `signInAs(page, email)` from `drive.ts` signs someone in from the home
  page. Anyone is who they say; only `OWNER` may create spaces.
- Find things by role and accessible name, as the features say them:
  `page.getByLabel("Name")`, `page.getByRole("button", { name: "Rename" })`.
  The pages are in English unless the drive sets `test.use({ locale:
  "fr-FR" })`, and follow `colorScheme`.
- The screens share one application and its data: give each what it creates
  a name of its own, with `project.name`, and end with `deleteSpace(page,
  space)` for a space where something was published: what it leaves is
  pictured, and shown to `OWNER`, in the drives that follow.
- `features/` says how to reach each feature and what proves it.
- Nothing pictures the prototypes of a drive by itself. Publish what there is
  to picture, then `await takePictures(PORT)`, from `dev/pictures.ts` and
  `playwright.config.ts`: `drives/pictures.spec.ts` is the pattern.

## Evidence

`capture(page, name)` writes `.dev/evidence/<name>-<screen>.png`, the whole
page or, given `"screen"`, what is on the screen, and `.yml`, what the page
tells a screen reader. Look at the screenshots: a drive that passes says
nothing of how a page looks.

A proof goes the way a user goes: through the forms and links, never by
calling the API to set things up for the page under proof. It captures the
state after each action, and reads what was stored from a second page, the
list after a rename for instance.

## Cleanup

The run stops what it started. `.dev/verify` is emptied by the next run and
`.dev/evidence` by nobody: remove the captures of an earlier change before a
new proof, with `rm -rf .dev/evidence`.

## Helpers

- `drive.ts`: `signInAs`, `capture`, `allow`, which has someone allow an
  agent, `deleteSpace` and `OWNER`, imported by the drives.
- `sites.ts`: sites worth a picture, one white and one black among them.
- `playwright.config.ts`: the ports, the screens and how the application
  starts. `mise run verify` is its only caller.
