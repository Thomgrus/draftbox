# The page about privacy

What draftbox keeps of people, for how long and why, which cookies it sets
and what rights they have, with what the installation says of itself. There
is a page only when the installation sets the four settings that
`.env.example` tells of, as the one of a drive does.

## Sub-features

- `privacy-read` reads the page in English or in French.
- `privacy-write` follows an address to write to whoever is responsible.

## How to get to it (user POV)

- The link `Privacy` at the foot of every page of the application, signed
  in or not. The sites of the prototypes have none.
- `/privacy` directly.

## Driving it with Playwright

Preconditions: none.

- Read: `getByRole("link", { name: "Privacy" })`, `Confidentialité` in
  French. The page is headed the same, and `On this installation` or `Sur
  cette installation` comes before what `dev/stack.ts` sets.
- Write: `getByRole("link", { name: "privacy@example.com" })`, twice on the
  page, has a `mailto:` address.

## Gotchas

- The times it tells come from the constants that enforce them: a change
  of one changes the page.
- What it says is kept is written by hand: a table or a cookie that is new
  or gone may make it false.
