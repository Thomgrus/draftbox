# Signing in, language and look

Someone signs in through the identity provider, comes back to the page they
asked for, chooses a language and a look that the browser keeps, and signs
out.

## Sub-features

- `sign-in-home` signs in from the home page.
- `sign-in-return` asks for a page before signing in and arrives there.
- `language` switches between English and French.
- `look` switches between the system's look, light and dark.
- `sign-out` ends the session.

## How to get to it (user POV)

- The `Sign in` link of the home page, `/`.
- Any address that needs a session, such as `/spaces/<slug>`.
- The `Language` and `Theme` buttons at the foot of every page.
- The `Sign out` button at the head of every page, once signed in.

## Driving it with Playwright

Preconditions: nobody is signed in.

- Sign in: `signInAs(page, "someone@example.com")`. The head of the page
  shows the address and `Sign out`.
- Return: `page.goto("/spaces/<slug>")`, then `prove(page, email)` from
  `e2e/identity.ts`. The address is the one asked for.
- Language: `getByRole("button", { name: "Français" })`. `html` has
  `lang="fr"`, and still after a reload.
- Look: `getByRole("button", { name: "Dark" })`. The button has
  `aria-current="true"` and the page is dark whatever the system asks.
- Sign out: `getByRole("button", { name: "Sign out" })`. The home page shows
  `Sign in`.

## Gotchas

- The pages of the identity provider are not draftbox: do not capture them
  as proof.
- The buttons are named in the language of the page: `Thème`, `Sombre`
  once in French.
