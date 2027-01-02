# An access that an agent proposes

Someone asks their agent to share a prototype. The agent shares nothing: it
prepares it and gives a link. The page behind it shows the owner whom that
is, letter by letter, and what they would open, and asks. Nobody tells the
agent what came of it.

## Sub-features

- `proposal-ask` shows the address first and large, the prototype, when it
  was proposed, and the application that did, as far as it is known.
- `proposal-first-at-domain` warns of an address at a domain that nobody of
  the space has yet.
- `proposal-confirm` gives the access and leads to the page of the
  prototype, which says so as after its own form.
- `proposal-refuse` gives nothing, and leads to the same page.
- `proposal-settled` tells who was proposed already has access, or is the
  owner, and asks nothing.
- `proposal-over` tells the same of a proposal that was answered, whose time
  is over, that never was, or that is for another account.

## How to get to it (user POV)

- Nothing in the pages leads there: the agent gives the link, which is
  `/proposals/<number>`. Who is not signed in signs in first and comes back.

## Driving it with Playwright

Preconditions: signed in as `OWNER`, with a prototype `Landing page`, and the
tokens of an agent that was allowed to publish, from `allow(page, agent)`.
`proposedBy(page.request, access_token, { prototype, email })` of
`e2e/agent.ts` calls the tool as that agent, and gives the link.

- Ask: `page.goto(link)`. The page is headed `Give access to this person?`
  and its main text starts with the address. Neither button has the focus.
- Domain: under the address, `The domain of this address is <domain>.`, or,
  when no one of the space has an address there, `First address at <domain>
  in this space.`
- Confirm: `getByRole("button", { name: "Give access" })`. The page of the
  prototype comes back, and its `getByRole("region")` says that the
  address can open it or, before any version, will.
- Refuse: `getByRole("button", { name: "Refuse" })`. The page of the
  prototype comes back, and lists no one more.
- Settled: propose whom it is shared with. `This person already has access`,
  with a link to the prototype and no button.
- Over: go back to the link once it is answered, or open one that waits from
  another account. `Nothing to confirm here with this account`, and the one
  it is for still finds it waiting.

## Gotchas

- An application has three proposals wait at most: answer them, or allow the
  application again.
- One lasts 15 minutes. No drive waits for that.
