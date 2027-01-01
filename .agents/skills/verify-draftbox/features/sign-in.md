# Signing in, language and look

Someone signs in through the identity provider, comes back to the page they
asked for, chooses a language and a look that the browser keeps, and signs
out.

## Sub-features

- `sign-in-home` signs in from the home page.
- `sign-in-return` asks for a page before signing in and arrives there.
- `sign-in-form` sends a form once the session is over, signs in again and
  arrives at the page of the form, with nothing done.
- `language` switches between English and French.
- `look` switches between the system's look, light and dark.
- `sign-out` ends the session.

## How to get to it (user POV)

- The `Sign in` link of the home page, `/`.
- Any address that needs a session, such as `/spaces/<slug>`.
- Any form of a page left open until its session is over.
- The names of the languages and of the looks at the foot of every page,
  buttons that read as text.
- The address signed in at the head of every page, `Account` on a phone,
  which unfolds the `Sign out` button.

## Driving it with Playwright

Preconditions: nobody is signed in.

- Sign in: `signInAs(page, "someone@example.com")`. The head of the page
  has `Account: someone@example.com`, by its label.
- Return: `page.goto("/spaces/<slug>")`, then `prove(page, email)` from
  `e2e/identity.ts`. The address is the one asked for.
- Form: `page.context().clearCookies()` ends the session here and at the
  identity provider. Send the form of the page: one headed `One moment`
  goes on by itself at once to the identity provider, then `prove(page,
  email)`. The address is the page of the form, which is as if never sent.
- Language: `getByRole("button", { name: "Français" })`. `html` has
  `lang="fr"`, and still after a reload.
- Look: `getByRole("button", { name: "Dark" })`. The button has
  `aria-current="true"` and the page is dark whatever the system asks.
- Sign out: `getByLabel("Account: someone@example.com")` unfolds the address
  and `getByRole("button", { name: "Sign out" })`. The home page shows
  `Sign in`.

## Gotchas

- A form is never answered with a redirection to sign in: Chromium holds a
  form to `form-action` wherever it is redirected, and tells its console
  alone. The language and the look are kept without a session, and go on by
  the same page when nobody is signed in, but on the home page.
- The pages of the identity provider are not draftbox: do not capture them
  as proof.
- The buttons are named in the language of the page: `Compte : …`, `Sombre`
  once in French.
