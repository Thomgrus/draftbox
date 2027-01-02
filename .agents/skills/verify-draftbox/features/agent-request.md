# The request of an agent

An application that someone uses, an agent, asks to act for them in
draftbox. It sends their browser here, they sign in if they are not, and a
page asks them: who asks, as whom, what the application could do and what it
could not, then where it comes from and where the answer goes, as far as it
is known. They allow or refuse, and the browser goes back to the application
with the answer.

## Sub-features

- `agent-request-allow` asks and, once allowed, sends the browser back
  with a code that the application exchanges for tokens.
- `agent-request-rights` tells what the application could do from what the
  person may do themselves as the page is shown.
- `agent-request-open-application` has someone who allows an application
  that their computer opens do so with a click.
- `agent-request-refuse` sends the browser back with `access_denied`.
- `agent-request-sign-in` has who is not signed in sign in first.
- `agent-request-over` tells of a request that cannot go on.

## How to get to it (user POV)

- Nothing in the pages leads there: the application that asks sends the
  browser to `/oauth/authorize?…`, which leads to `/agents/requests/<uid>`.
- `/agents/requests` directly, the page of a request that cannot go on. A
  request whose client or return address is not known ends there too.

## Driving it with Playwright

Preconditions: none. `startAgent()` from `e2e/agent.ts` is the one client
that the application of this machine knows, `Example Agent`, listening on a
port of its own.

- Ask: `page.goto(agent.asking)`, then `prove(page, email)` when nobody is
  signed in. The page is headed `Allow this application?` and shows
  `Example Agent` as the name it gives itself, the address signed in, one line
  for seeing, one for creating and publishing and one for proposing to share,
  which comes with publishing, two lines for what no application can do, `agent.example`
  and the rest of the address it is described at, and a warning that the
  answer goes to an application on this computer, with `127.0.0.1:<port>`.
- Rights: `guest@example.com`, who may not create spaces and owns none,
  reads `Create and publish, but only once you may yourself`, where `OWNER`
  reads `Create spaces and prototypes, and publish versions`.
- Allow: `getByRole("button", { name: "Allow" })`. A page headed `One
  moment` goes on by itself at once, unless `stayAfterAnswer(page)` has it
  stay: it then shows a `Go on` link after five seconds. The browser ends
  at `ANSWERED`, and `agent.answers[0].get("code")` is the code. A second
  view:
  `request.post("/oauth/token", { form: agent.exchanging(code) })` answers
  200 with the tokens.
- Open an application: the same from
  `agentOpenedAt("com.example.agent:/callback").asking`. The page after
  `Allow` is headed `One last step` and stays: its link `Open the
  application` leads, once, to the address of the application, with the
  code. For who signed out in between, it leads to signing in, then to the
  same page.
- Refuse: `getByRole("button", { name: "Refuse" })`. The browser shows
  `ANSWERED`, and `agent.answers[0].get("error")` is `access_denied`.
- Over: go back to the page that asked once it is answered. It is headed
  `This request cannot go on`.

## Gotchas

- The person is asked every time, whatever they allowed before.
- The page is shown to the browser that the request began in, signed in
  as the person it was put to: anyone else finds `This request cannot go
  on` there.
- A request for no scope that draftbox gives, for instance `delete` alone, is
  answered `invalid_scope` without a question. One that names no scope asks
  for reading.
- An answer leads to that page and not to a redirection: Chromium holds a
  form to `form-action` wherever it is redirected, and tells its console
  alone.
- The application reads the document of a client from the network, and
  reaches no address of this machine for it. `dev/known-agent.ts` has the
  one of `dev/agent.ts` known without that, on this machine alone.
- No drive sees a browser open an application: this machine has none for
  the scheme. What the browser is sent to is in the `location` of the
  answer to the link.
- Call `agent.stop()` at the end of a drive.
