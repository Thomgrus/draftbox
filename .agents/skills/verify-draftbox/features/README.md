# What to verify in draftbox

One file per feature someone reaches in the pages. Each says what the
feature is, how to get to it, how to drive it and what proves it. A proof
that drives one way in says nothing of the others listed.

Every run of `mise run verify` starts an application with no data. Its
drives and its two screens share it, one after the other, and each starts
with nobody signed in.

`mise run lint` fails when a page of the application is in none of these
files: a new page gets its feature in the change that adds it.

- [The home page](./home.md)
- [Signing in, language and look](./sign-in.md)
- [The spaces of someone](./spaces.md)
- [The prototypes of a space](./space-prototypes.md)
- [The page of a prototype](./prototype.md)
- [A prototype open to anyone](./public-link.md)
- [The access of a space](./space-access.md)
- [The settings of a space](./space-settings.md)
- [The request of an agent](./agent-request.md)
- [An access that an agent proposes](./proposed-access.md)
- [The applications someone allowed](./connected-agents.md)
- [An address that opens nothing](./refused-visit.md)
- [The page about privacy](./privacy.md)
