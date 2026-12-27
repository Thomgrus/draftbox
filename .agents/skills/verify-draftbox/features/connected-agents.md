# The applications someone allowed

What someone allowed an application, an agent, to do for them goes on after
they sign out, for 30 days at most. A page lists the applications that can
still act for them, each with the name it gives itself, the host it is
described at, what it can do, when they last allowed it and when that ends.
They revoke one there, and it can do nothing more at once.

## Sub-features

- `connected-agents-list` shows what can still act for who is signed in,
  one entry for each application, or that nothing can.
- `connected-agents-revoke` ends the access of one, after a second click.

## How to get to it (user POV)

- The link `Applications` at the top of every page, once signed in.
- `/agents` directly. Who is not signed in signs in first and comes back.

## Driving it with Playwright

Preconditions: someone signed in who allowed an application, as in
[The request of an agent](./agent-request.md). `agentOpenedAt(redirect,
name)` from `e2e/agent.ts` is another application for each address and name
it is given.

- List: `getByRole("link", { name: "Applications" })`. The page is headed
  `Connected applications`, with one list item for each.
- Revoke: `getByLabel("Revoke access: Example Agent (agent.example)")`
  unfolds what it does, then `getByRole("button", { name: "Revoke Example
  Agent (agent.example)" })`. The entry is gone from the list. A second
  view: `request.post("/oauth/token", { form:
  agent.refreshing(refresh_token) })` answers 400 with `invalid_grant`.
- None: the page says `No application can use draftbox for you.`

## Gotchas

- An application that was allowed and never exchanged its code is listed
  for the minute that the code lasts.
- One allowed several times is one entry, and revoking it ends them all.
- An application of the `dev/agent.ts` kind is always described at
  `agent.example`: tell them apart by name.
