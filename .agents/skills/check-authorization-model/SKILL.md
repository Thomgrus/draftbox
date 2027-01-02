---
name: check-authorization-model
description: Check a change against the TLA+ model of what an agent may do for someone through /mcp and how it gets its tokens (grants, codes, refresh tokens, publishing tickets, proposals to share, revocation, the rights of the person at each call). Use when a change touches the configuration of the authorization server, the consent or the check of the session before it, the token checks on /mcp, revoking a grant, refresh tokens, the tickets that publish a folder, what an agent proposes to share and the page that confirms it, scopes, the page of connected agents, or what removes stored grants and tokens.
---

# Check the model of what an agent may do through /mcp

`model/Authorization.tla` follows one person, who owns one space, through
every order of these steps: sign in, sign out, lose their rights, approve a
request, revoke a grant, have a grant come to its end, present a code or a
refresh token, use it up, ask for a ticket to publish, propose to share,
confirm that or drop it.
Two parties run software of their own: the agent the person means to
connect, and a rogue. The rogue has a client of its own, starts requests
under the name of either client, takes a code or a refresh token of the
agent once, and hands the agent a code of its own. A grant is what one
approval gives one client. A call to `/mcp` is no step, since none changes
anything that is followed here, a grant, a token or a right, whatever it
creates or publishes: the model says in which states one would be answered.
A call with a ticket is answered in the same way, for the grant that the
ticket was asked under. A proposal is the one thing an agent leaves that
changes a right later, once the person confirms it: proposing and confirming
are steps.
TLC checks it with `mise run model`, which is part of `mise run check`.

## What is checked

- **Approved.** A grant goes to a party the person approved a request of.
  Broken, software on the machine of the person gets tokens under the
  name of their agent and nobody is asked.
- **MadeSignedIn.** No grant is made on a browser the person has no session
  in. Broken, whoever uses that browser next connects an agent to their
  account.
- **CodeUsedOnce, CodeToStarter.** A code is exchanged once, by the party
  that began the request it answers. Broken, whoever reads a code on its
  way gets the tokens, or an agent ends up working with a grant that
  someone else began.
- **OverAnswersNothing.** A grant that the person revoked, or that came to
  its end, answers nothing from that step on, by a token or by a ticket.
  Broken, an agent they removed goes on.
- **TakenAnswersNothing.** Once two parties have presented the same refresh
  token of a grant, it answers none but the party it was given to. Broken,
  whoever took a refresh token keeps the grant.
- **ForMcpOnly, TokenOnly.** `/mcp` answers a token the person approved for
  it and nothing else: no token made for another resource, no cookie.
  Broken, a page open in the browser of the person calls `/mcp` as them.
- **WithinRights.** An agent does nothing the person may not do when the
  call comes. Broken, an agent still reads a space after its share was
  taken back.
- **NeverShares.** No token, no ticket and no number of a proposal gives
  access to someone else, on any route. Broken, whoever reads the link that
  an agent gave shares a prototype of the person.
- **ConfirmedOnce.** A proposal is confirmed once. Broken, an access taken
  back comes again from a link that was used.
- **OverProposesNothing.** A grant that the person revoked, or that came to
  its end, has nothing left to confirm. Broken, they remove an agent, and
  what it proposed still waits for a click.
- **ConfirmWithinRights.** A confirmation gives nothing that the person may
  not give when it comes. Broken, they lose a space and still share it.
- **NeverMakesPublic.** No token and no ticket makes a prototype public, on
  any route. Broken, an agent opens a prototype to anyone who has its
  address.

These rules of the design make them hold, and `model/check.ts` checks that
the model breaks without each.

- `Pkce`: a code is exchanged only with the verifier of its request.
  Without it (`NoPkce.cfg`), the rogue reads the code on its way and
  exchanges it.
- `CodeOnce`: a code that was exchanged is refused and ends its grant.
  Without it (`CodeReusable.cfg`), the same code gives tokens twice.
- `Refresh = "detect"`: a refresh token is replaced when used, and the old
  one coming back ends the grant. Kept as it is (`RefreshKept.cfg`), the
  rogue takes it and both go on. Replaced with the old one only refused
  (`ReuseUndetected.cfg`), the rogue uses it first, the agent is refused,
  and the rogue goes on.
- `ConsumeOnce`: using a code or a refresh token up is one
  write that fails when another request used it first, and that failure
  ends the grant. Without it, the agent sends its code twice at once, both
  are found good before either is used up, and both get tokens
  (`CodeRaced.cfg`). The same goes for the agent and the rogue sending one
  refresh token at once (`ConsumeRaced.cfg`).
- `KeepUsed`: a refresh token that was used stays known for as
  long as its grant lives. Without it (`UsedForgotten.cfg`), the rogue uses
  a refresh token, the database forgets it, and the agent sending it is
  told it does not exist: nothing ends the grant.
- `CheckAudience`: `/mcp` answers only a token made for it. Without it
  (`AudienceUnchecked.cfg`), a token the person gave the client of the
  rogue for something else is answered.
- `RightsAtCall`: `/mcp` reads what the person may do when the call comes.
  With what they could do at the approval (`RightsAtGrant.cfg`), they lose
  the space and the agent still gets in.
- `CheckSession`: an approval needs the session of the application at that
  moment. With the session the authorization server keeps for itself
  (`ProviderSessionTrusted.cfg`), a grant is made after the person signed
  out.
- `AskEachTime`: each request is put to the person. With a
  request answered from an earlier grant for the same client
  (`ConsentRemembered.cfg`), the rogue names the client of the agent, has
  the answer sent to a port of the same machine, and gets a grant with no
  one asked.
- `Revokes = "all"`: revoking removes the grant and, with it, its code and
  tokens, which cannot be stored without it. Removing the grant alone
  (`GrantRowOnly.cfg`) leaves an access token that is answered. Removing
  the access tokens alone (`AccessTokensOnly.cfg`) leaves a code or a
  refresh token that gives a new one.
- `TicketTied`: a ticket leaves the database with its grant, and cannot be
  stored without it. Without it (`TicketUntied.cfg`), the person revokes the
  grant and a ticket of it still publishes.
- `TicketEnds`: a ticket ends no later than its grant. Without it
  (`TicketOutlasts.cfg`), the grant comes to its end and a ticket asked for
  just before still publishes.
- `ConfirmNeedsSession`: a proposal is confirmed with the session of the
  person, and its number alone gives nothing. Without it
  (`ProposalIsBearer.cfg`), the agent, which made the link, follows it.
- `TakeOnce`: confirming takes the proposal in one write, and who finds it
  gone gives nothing. Without it (`ProposalRaced.cfg`), two confirmations at
  once both find it, and both give the access.
- `ProposalTied`: a proposal leaves the database with its grant, and cannot
  be stored without it. Without it (`ProposalUntied.cfg`), the person revokes
  the grant and what it proposed can still be confirmed.
- `ProposalEnds`: a proposal ends no later than its grant. Without it
  (`ProposalOutlasts.cfg`), the grant comes to its end and a proposal made
  just before can still be confirmed.
- `RightsAtConfirm`: what the person may share is read when they confirm.
  With what they could share at the proposal (`RightsAtProposal.cfg`), they
  lose the space and still give access to it.
- `McpBearerOnly`: `/mcp` does not look at the cookie of a session. Looking
  at it (`CookieOnMcp.cfg`), it answers any page the browser has open.
- `ApiCookieOnly`: the routes of the browser do not look at a token or a
  ticket.
  Looking at it, an agent shares a space (`TokenOnBrowserRoutes.cfg`), and
  makes a prototype public (`TokenMakesPublic.cfg`).

`SessionEnds = "nothing"` is a choice, and no rule: the end of a
session leaves the grants of the person as they are.
`AgentWorksSignedOut.cfg` is expected to break `IdleSignedOut`, and its
trace is an agent that still works once the session is over. With
`SessionEnds = "grants"` (`SignOutEndsGrants.cfg`), `IdleSignedOut` holds:
no agent works past a session, which lasts a day at most without the
person coming back.

## Does a change touch it

It does when it changes what a step of the model stands for. Each line
says where a step lives, what of `oidc-provider` carries it, and the
constants of the model that say how it behaves. Whoever makes another
choice than a constant says changes the constant first, in
`model/Authorization.cfg` and `model/TwoGrants.cfg`, and runs the check.

| Step | Constants | Code | `oidc-provider` |
| --- | --- | --- | --- |
| SignIn, SignOut | `SessionEnds` | `src/application/open-session.ts`, `close-session.ts`, `resolve-session.ts`. The end of a session does nothing to grants: nothing in them reads the storage of the authorization server | `expiresWithSession` answering no: no token is tied to the session of the provider (`ttl.Session`), which lasts one request and which the design never trusts |
| Lose | none | `src/application/revoke-access.ts`, `delete-space.ts`, `can-create-space.ts`, which exist | none |
| Request | none | `src/adapters/authorization-server/server.ts`, the configuration of the provider, which `src/adapters/http/authorization.ts` hands the requests of its addresses to | `features.clientIdMetadataDocument` (`ack: "draft-03"`, `allowFetch`, which refuses an address that `parseClientId` of `src/domain/agent.ts` does, `allowClient`), `features.resourceIndicators.getResourceServerInfo` with `/mcp` as the one resource, `clientAuthMethods` and `responseTypes`, `extraParams.scope`, which leaves in the request the scopes that a consent gives and no other, `extraClientMetadata`, which drops the `scope` of a document: it neither gives nor takes any |
| Approve | `CheckSession`, `AskEachTime` | the same file, in the request that gives the code: `findAccount` knows no one but who is signed in at the application, and `loadExistingGrant` then stores the grant, of the answer given on the page, with the name the client gave itself then. That answer is `allow` of `pending`, which `src/adapters/http/ui/pages.tsx` calls at `AGENT_REQUEST` for who is signed in there, before a page that sends the browser on to that request. `connecting` in `src/domain/agent.ts`: what a consent gives, of `AGENT_SCOPES`, which has none for deleting | `interactions.policy`: a `Prompt` before the others, whose `Check` asks for an account, then the `consent` prompt. `loadExistingGrant` giving a grant for `ctx.oidc.result.consent` and none otherwise. The page shows the address of the client, its host first to see, and the host the answer goes to |
| PresentCode | `Pkce`, `CodeOnce` | `src/adapters/postgres/authorization-adapter.ts`: `find`, and `revokeByGrantId`, which removes the grant and, with it, its rows. `server.ts` takes public clients alone, which the provider asks for it | the `authorization_code` grant with `pkce`: it checks the verifier, then reads `consumed`, and revokes on a second use |
| FinishCode | `ConsumeOnce`, `CodeOnce`, `Revokes` | the same file: `consume` is one statement that uses the row up or, when it is used or gone, removes the grant and fails with `InvalidGrant`, which the provider answers the request with. `upsert` of a token fails the same way once its grant is gone: `authorization_tokens` in `schema.ts` ties each row to its grant | Adapter `consume`, then `upsert` of each token |
| PresentRefresh | `Refresh` | the same file, as for a code, and `server.ts` | the `refresh_token` grant with `rotateRefreshToken: true` and `issueRefreshToken`: a consumed token revokes the grant |
| FinishRefresh | `Refresh`, `ConsumeOnce` | the same file, as for a code | Adapter `consume`, then `upsert` of each token |
| Forget | `KeepUsed` | `src/adapters/postgres/authorization-records.ts`, which `src/application/sweep.ts` runs: it removes a row past its time and no other. `ttl` in `server.ts`, from `src/domain/limits.ts`: a refresh token ends when its grant does, and an access token no later | `ttl.RefreshToken` giving what is left of the grant |
| Revoke | `Revokes` | `removeGrants` in `src/adapters/postgres/grant-removal.ts`, one statement that removes grants and, with them, their rows. The page of connected agents calls it through `src/application/revoke-agent.ts` and `revoke` of `src/adapters/postgres/agent-grant-repository.ts`, for every grant that who is signed in gave one client; the authorization server through `destroy` and `revokeByGrantId` of `authorization-adapter.ts`, for one grant | Adapter `destroy` of the grant. `revokeGrantPolicy` changes nothing here: the adapter removes the grant whenever the provider revokes its tokens |
| End | `TicketEnds`, `ProposalEnds` | `withinGrant` in `src/adapters/authorization-server/server.ts`: an access token ends no later than its grant, and a refresh token with it. `insert` of `src/adapters/postgres/publishing-ticket-repository.ts`: the same of a ticket, by the clock of the database, which `find` reads too. `insert` of `access-proposal-repository.ts` does as much for a proposal (`ProposalEnds`) | `ttl` |
| Ticket | `TicketTied` | the tool `publish_folder` in `src/adapters/mcp/tools.ts`, then `issuePublishingTicket` in `src/application/publishing-ticket.ts` and `insert` of the same repository, one transaction that holds the grant, then the prototype, before it stores the ticket. `publishing_tickets` in `schema.ts` ties each row to its grant and to its prototype | none: the provider knows nothing of tickets |
| Propose | `ProposalTied` | the tool `propose_access` in `src/adapters/mcp/tools.ts`, then `proposeAccess` in `src/application/access-proposal.ts` and `insert` of `src/adapters/postgres/access-proposal-repository.ts`, one transaction that holds the grant, which has the proposals of one grant counted one after the other, then the prototype, before it stores the proposal. `access_proposals` in `schema.ts` ties each row to its grant and to its prototype | none: the provider knows nothing of proposals |
| Confirm | `ConfirmNeedsSession`, `TakeOnce`, `RightsAtConfirm` | `PROPOSAL` in `src/adapters/http/ui/pages.tsx`, which reads the cookie only and passes the check of a form sent from another site, then `confirmProposal` in `src/application/access-proposal.ts`: `take` of the same repository is one statement that removes the proposal of who is signed in and gives what it held, and `grant-access.ts` then reads what they may share as it does for a form | none |
| Drop | none | the same page, for who refuses, which takes the proposal and gives nothing. Past its time `find` and `take` no longer see it, and `deleteExpired`, which `src/application/sweep.ts` runs, removes the row | none |
| Answers, to a ticket | `RightsAtCall` | `src/adapters/http/publishing.ts`: it takes the ticket from the `Authorization` header alone, at each request, and hands `prepareVersion` and `publishVersion` what `resolvePublishingTicket` found: the agent, through `allowed`, and the one prototype of the ticket. Both read the rights of the person when they run | none |
| Answers | `CheckAudience`, `RightsAtCall`, `McpBearerOnly` | `src/adapters/mcp/server.ts`: `verified` takes the token from the `Authorization` header alone, at each request, asks `given` of `src/adapters/authorization-server/server.ts` for it and compares its audience. `src/adapters/mcp/tools.ts`: each tool runs through `needing`, which names its scope, `read` or `publish`, and hands its use case the agent and never the person. `src/domain/agent.ts`: `allowed` is the only way from an agent to the actor of a use case, each use case names its scope in `src/application/ports/driving.ts` and reads the rights of the person when it runs, and those for sharing, for making a prototype public, for deleting and for what is done to a space that exists take a person alone. Creating a space takes `publish`, and `src/application/create-space.ts` reads the list of creators when it runs | `AccessToken.find`, which reads the row of the token: past its time or gone with its grant, there is none |
| A browser route answering a token or a ticket | `ApiCookieOnly` | `src/adapters/http/api.ts` and the pages, which read the cookie only: `tests/composition/mcp.database.test.ts` sends them a token, and `mcp-folder.installation.test.ts` a ticket | none |
| Leak, Plant | `Theft` | none: what the rogue does | none |

Each step of the model is one indivisible step. A change that splits one,
for instance a revocation that removes the tokens and the grant in two
transactions, or that joins two, for instance a refresh token read and used
up in one statement, is a change to the model first.

FinishCode and FinishRefresh are the one step the code does in several
writes: the provider uses the row up, then stores each token. Whatever
comes between them, a revocation or a request that ends the grant, leaves
what the model has when it comes after: the grant is gone, and the tokens
are refused for want of it, or stored and removed with it.

The page of connected agents revokes every grant that a person gave one
client in one statement: Revoke of each, with nothing between them. A grant
approved while it runs is one approved after, and stays.

The steps of the storage, PresentCode to Forget, were last read against
the code on top of commit `9149ccc`. SignIn, SignOut and the lifetimes of
Forget were last read against the code on top of commit `7d024de`, Request
and Approve on top of commit `45105e6`, the browser routes on top of commit
`adb82a1`, with the forms and the routes of the API that make a prototype
public and private again, Revoke, with the page that revokes, on top of
commit `8a97fb7`, and Answers, to a token and to a ticket, on top of commit
`00befb7`, with the allowance that is spent before each. End and Ticket were
last read against the code on top of commit `c43e49e`, with what tickets
changed of Forget, Revoke and the browser routes: the sweep removes the
tickets that are over, a revoked grant takes its tickets along, and the page
of connected agents shows a client for as long as it holds a ticket. Propose,
Confirm and Drop were written on top of commit `79c0d10`, with what they
changed of Revoke, End and the browser routes: a revoked grant takes its
proposals along, and a proposal keeps no client on the page of connected
agents, as it lets an application do nothing. Move these forward only after reading the steps against the code at the new
commit.

Answers is two reads in the code, the token and then the rights: a grant
revoked between them has that one call answered, as if it had come before.
A call that publishes sends files to the storage after its token was read,
and may wait for a sweep: one that is under way when the grant is revoked
still publishes, seconds later. It reads the rights again right before it
does, and a prototype that was deleted meanwhile gets no version.

Approve is the request that gives the code. The page before it stores no
grant, only the answer of the person on the request that waits: signing out
between the two leaves nothing, and the same person signing in again on that
browser, while the request waits, is not asked twice. It stores the grant,
then its code, in two writes: whatever revokes the grant between them has
the code refused for want of it, and a process that ends there leaves a
grant that gives nothing.

Confirm is two writes in the code: the proposal is taken, then the access is
given, which reads the rights of the person again. A process that ends
between them gives nothing, and the proposal is gone: the person shares from
the page of the prototype. A grant revoked between them has that one
confirmation go on, as if it had come before.

## Run it

```
mise run model
```

It passes when TLC says the design holds and each broken design breaks its
invariant. Read every result with the pstack `/statechart` skill: it tells a
violation as its shortest path in plain words, and draws the states when the
check passes.

## A failure: bug or modeling error

- `Authorization` or `TwoGrants` reports a violation: replay the steps TLC
  lists in the code. If the code can do them in that order, it is a bug in
  the design or the code: report it, and do not weaken the invariant or the
  model to pass. If the code cannot, a step of the model is wider than the
  code: narrow the step and say which code makes it so.
- A broken design stops breaking: the model no longer needs that rule, or
  the invariant lost its teeth. Find which before changing `model/check.ts`.
- `AgentWorksSignedOut` stops breaking: agents no longer work once a session
  is over. If that is meant, it is the other choice: set `SessionEnds` and
  say so here.

## An intended change

Change `model/Authorization.tla` first, run the check, then change the
code. A new rule of the design gets a constant, a configuration without
it, and its line in `model/check.ts`.

## What it does not cover

One person and one space. `Authorization.cfg` has one grant, three refresh
tokens one after the other, two requests reading its code at once, and the
rogue taking one thing. `TwoGrants.cfg` has two grants, one refresh token
each, one request at a time for a code, and nothing taken. A grant has one
proposal at a time. Another account that follows a link is not in it, as there
is one person: `tests/contracts/access-proposal-repository.ts` tries that one.
Reading and
publishing are one scope. Rights are lost all at once and never come back.

The model has no clock. A grant may come to its end at any step, and
nothing else expires in it but a proposal: not a code, an access token, a
ticket. A rogue that uses a refresh token before the agent keeps the grant
until the agent next sends its own, and the lifetime of a grant is the
only bound on that. An access token taken from the agent is not followed
either: its lifetime bounds it. Neither is a ticket, a bearer as well: it publishes
to one prototype for `LIMITS.publishingTicketAge` at most.

It says nothing of HTTP: the address a code is sent to, which the provider
compares with the document of the client, the `state` and `iss` an agent
checks, the fetch of that document, the limits on how often an endpoint is
asked. The allowance of an agent, `src/application/spend-allowance.ts`, is
such a limit: it outlives every grant and only ever takes an answer away.
Whoever approves is taken to be the person as long as they have a
session: a consent sent from another site, or approved by mistake, is not
in it. Nothing ties the TypeScript to the model but this skill and review.
