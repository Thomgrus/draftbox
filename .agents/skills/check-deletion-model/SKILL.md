---
name: check-deletion-model
description: Check a change against the TLA+ model of removing what a prototype no longer needs, when it is deleted and when it drops its oldest versions (database rows and stored files, with no shared transaction). Use when a change touches creating or deleting a prototype or a space, preparing or publishing a version, the versions a prototype keeps, upload targets or their lifetime, or the sweep of files and contents to remove.
---

# Check the model of removing what a prototype no longer needs

`model/Deletion.tla` follows one prototype id through every order of these
steps: create, prepare a version (claim its contents, then ask the storage),
upload, publish (read what tells the removals apart, look at the storage,
store the version and drop the oldest past those a prototype keeps),
delete, sweep the files of a deleted prototype, sweep a content that no
version uses (say it is being removed, have the storage remove it, forget
it). A step is one transaction or one call to the storage, never both.
TLC checks it with `mise run model`, which is part of `mise run check`.

## What is checked

- **PublishedFilesKept.** The files of a version that can be read are in the
  storage. Broken, a live prototype answers with missing files.
- **LeftoversKnown.** Files of a prototype that is no more are known to the
  sweep. Broken, files stay in the storage for good and nothing finds them.
- **UnusedKnown.** A content that the storage has and no version uses is
  known to the sweep. Broken, it stays for as long as its prototype does.
- **ToldKept.** A content that a browser was told the storage has, or that
  it sent there, is still there while its upload targets work. Broken, a
  publication that did what it was told is refused.
- **LeftoversRemoved, UnusedRemoved.** Files of a deleted prototype and
  contents that no version uses end up removed, as long as the sweep keeps
  running. `Removal.cfg` checks them, with one version kept.

These rules of the design make them hold, and `model/check.ts` checks that
the model breaks without each:

- `WaitForTargets`: the sweep leaves a deleted prototype alone until no upload
  target made for it can still work (`LIMITS.uploadTime` after the deletion).
  Without it (`SweepAtOnce.cfg`), an upload lands after the sweep.
- `RefuseTakenId`: an id is not given to a new prototype while files of the
  one that had it are still to be deleted. Without it (`IdTakenAgain.cfg`),
  the new prototype loses its files to the sweep of the old one.
- `TrimRemoves = "nothing"`: a publication that drops a version removes
  nothing from the storage. It writes the contents of that version down for
  the sweep. Removing them all at once (`TrimRemovesAll.cfg`) takes a
  content from a version that is kept. Removing at once those that no kept
  version uses (`TrimRemovesUnused.cfg`) takes it from a publication that
  was told the storage has it.
- `CheckRemovals`: a publication stores nothing when the sweep has finished
  a removal for the prototype since before it looked at the storage
  (`prototypes.removal`, which changes with each and is never the same for
  two prototypes). Without it (`TrustEarlyLook.cfg`), a publication finds a
  content, the sweep removes it and forgets it, and the version that uses
  it is stored.
- `CheckMarks`: a publication stores no version that names a content the
  sweep says it is removing. Without it (`IgnoreMarks.cfg`), the version is
  stored between the word of the sweep and the removal.
- `WaitForClaims`: the sweep leaves a content alone until no upload target
  made by a preparation that named it can still work. Without it
  (`SweepClaimed.cfg`), an upload lands after the sweep forgot the content.
- `ClaimAllNamed`: preparing a version claims every content it names, those
  the storage already has too. Without it (`ClaimMissingOnly.cfg`), the
  sweep removes a content that the browser was just told not to send.
- `RefuseMarked`: nothing is prepared with a content the sweep says it is
  removing. Without it (`ClaimMarked.cfg`), the removal takes what the
  browser has just sent.
- `RemoveOnlyMarked`: the one thing the design asks of time for a version
  to keep its files. The code holds most of it: a mark carries the
  database's `now()`; before each lot of requests the sweep asks the
  database, in one statement with nothing held after, whether the contents
  are still its own to remove and have been for less than
  `LIMITS.removalSendTime` by that clock, and sends nothing more once the
  answer is no; another sweep takes a mark over only once
  `LIMITS.removalTime` has passed by that same clock, after which the
  first is told no whatever its machine did meanwhile, were it suspended.
  A stopwatch of the sweep counts the send time too and can only stop it
  sooner. What is left to assume, as `src/domain/limits.ts` lists: the
  requests of one lot do not leave minutes after the answer of the
  database, a request reaches the storage or is given up within the
  seconds the storage is given to start its answer, the storage does what
  it received within the time between the two, or never does, and the
  clock of the database is not set forward by as much, by a correction or
  by another database taking its place, while the requests of one lot are
  on their way.
  Without it (`LateRemoval.cfg`), a removal lands after the content was
  uploaded and published again.

## Does a change touch it

It does when it changes what a step of the model stands for:

| Step | Code |
| --- | --- |
| Create | `src/application/create-prototype.ts`, `PrototypeRepository.insert`, which refuses the id of a row of `deleted_prototypes`, and a space that is gone |
| Prepare, Expire | `src/application/claim-contents.ts`, which `src/application/prepare-version.ts` and `src/application/publish-texts.ts` both begin with, `PrototypeVersionRepository.claim`, `LIMITS.uploadTime`: one transaction holds the row of the prototype, refuses when a content is being removed, and claims the contents in rows of `loose_contents`. The time of a claim and of a target is counted from an instant read before the prototype is looked for, so a target made late, or a content the application sends late, is taken no later |
| Tell | `src/application/claim-contents.ts`, `PrototypeFileStore.missing`, then `src/application/prepare-version.ts`, `uploadTarget`, once the claim is stored, with no transaction open |
| Upload | the storage itself, which asks the database nothing. It takes a content at an upload target alone, from a browser or, for the files whose text an agent gives, from the application, through `PrototypeFileStore.send`, or from the script that an agent runs to publish a folder, `src/publisher`, which is told the targets as a browser is, so all send for as long as the claim leaves them. `send` signs a target of its own, for the address at which the server reaches the storage, counted from the instant of its claim: a content that the application sends late is refused as that of a browser is |
| Begin, See | `src/application/publish-version.ts`: `PrototypeVersionRepository.removal`, then `PrototypeFileStore.missing`, with no transaction open |
| Publish, Refuse | `PrototypeVersionRepository.publish`: one transaction holds the row of the prototype, refuses when `removal` changed or a content of the version is being removed, stores the version, drops those past `LIMITS.versionsPerPrototype` and writes their contents in `loose_contents`. It stores nothing for a prototype that is gone. The picture of a version goes with its row, by the foreign key of `prototype_previews`, here and in Delete |
| Delete | `src/application/delete-prototype.ts`, `PrototypeRepository.delete`: one transaction removes the rows, those of `loose_contents` too, and writes the row of `deleted_prototypes`, with an instant asked for once the prototype is held. `src/application/delete-space.ts`, `SpaceRepository.delete`: the same step for every prototype of a space at once, in one transaction with the rows of the space, through `removePrototypes` in `src/adapters/postgres/prototype-removal.ts`, which both deletions share. It takes along the tickets that publish the prototype, what agents proposed to share of it, and that the prototype is public, which is on its row |
| SweepDeleted | `src/application/sweep.ts`, `PrototypeRepository.sweep`, `PrototypeFileStore.removeAll`, `sweptSince` and `LIMITS.sweepMargin`: one transaction for each deletion holds its row while the files go, then removes the row. The one place where a transaction stays open around the storage: the row it holds is what keeps another sweep away |
| Mark | `src/application/sweep.ts`, `PrototypeVersionRepository.sweep`, `sweptSince`, `LIMITS.removalTime`: one transaction chooses a prototype, holds its row, reads the rows of `loose_contents` that are due and whether a version uses each, removes the rows of those a version uses and writes `removing_since` on the others, with the database's `now()`, after the stopwatch of that removal was started. It takes over the same way what another sweep wrote there longer ago than the removal time |
| Remove | `PrototypeFileStore.remove`, with no transaction open, `LIMITS.removalSendTime`, what `PrototypeVersionRepository.sweep` hands a removal to ask whether the contents are still its own, and the `Stopwatch` port: no lot of requests leaves once the database or the stopwatch has said no |
| Forget | `PrototypeVersionRepository.sweep`: one transaction changes `prototypes.removal` and removes the rows this sweep marked. Nothing but the two sweeps removes files. `src/composition/sweep.ts` is the command that runs them |

Each step of the model is one indivisible step. A change that splits one, for
instance a deletion that removes the rows and writes the row of files to
delete in two transactions, or that joins two, for instance a transaction
kept open while the storage is asked, is a change to the model first.

`src/application/publish-texts.ts` adds no step. It runs those of a browser
one after the other, Prepare, Tell, Upload, Begin, See and Publish, and all
of them again from Prepare when the sweep was in the way, so what it sends
each time is counted from a claim of its own. Nor does a ticket: a script that
shows one runs the steps of a browser, through `src/adapters/http/versions.ts`,
which both share.

Nor does `src/application/take-previews.ts`, which pictures what versions
look like. It reads files as a visitor does and removes none, and a picture is
a row, not a file: one statement writes it while its version is stored, and it
goes in the transaction that deletes the version, so nothing is left of it to
sweep. A picture kept in the storage would be another matter.

Last confirmed when the sweep came to ask the database before each lot of
requests, on top of commit `d35bd18`, and for what the application uploads
itself, from Prepare to Publish, on top of commit `348c8ac`, and for the tickets, in
Upload and Delete, on top of commit `c43e49e`, and for the pictures, in
Publish and Delete, on top of commit `8e36e9f`, and for the proposals to
share, in Delete, on top of commit `79c0d10`. Move
this forward only after reading the steps above against the code at the new
commit.

## Run it

```
mise run model
```

It passes when TLC says the design holds and each broken design breaks its
invariant. Read every result with the pstack `/statechart` skill: it tells a
violation as its shortest path in plain words, and draws the states when the
check passes.

## A failure: bug or modeling error

- `Deletion` or `Removal` reports a violation: replay the steps TLC lists in the code. If
  the code can do them in that order, it is a bug in the design or the code:
  report it, and do not weaken the invariant or the model to pass. If the
  code cannot, a step of the model is wider than the code: narrow the step
  and say which code makes it so.
- A broken design stops breaking: the model no longer needs that rule, or the
  invariant lost its teeth. Find which before changing `model/check.ts`.

## An intended change

Change `model/Deletion.tla` first, run the check, then change the code. A new
rule of the design gets a constant, a configuration without it, and its line
in `model/check.ts`.

## What it does not cover

One prototype id, two contents, two versions kept, one publication followed
step by step beside others that happen at once, and a design: nothing ties
the TypeScript to the model but this skill and review. The model has no
clock. Three things rest on time: the sweep waits the upload time and
`LIMITS.sweepMargin`, for clocks that differ, for the end of the
transaction of a deletion, and for an upload that began just in time; a
sweep takes over the removals of another after `LIMITS.removalTime`, as
`RemoveOnlyMarked` tells above; a
content a browser was told not to send stays for the upload time. An upload
that takes longer than the margin to finish still lands after the sweep,
and nothing finds it. It says nothing of reading a file while its prototype
is being deleted or its version dropped, of an object put under the id of a
prototype by other means than an upload target, or of what was uploaded
before contents were claimed.
