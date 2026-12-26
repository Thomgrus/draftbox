---
name: check-deletion-model
description: Check a change against the TLA+ model of removing what a prototype no longer needs, when it is deleted and when it drops its oldest versions (database rows and stored files, with no shared transaction). Use when a change touches creating or deleting a prototype or a space, preparing or publishing a version, the versions a prototype keeps, upload targets or their lifetime, or the sweep of files and contents to remove.
---

# Check the model of removing what a prototype no longer needs

`model/Deletion.tla` follows one prototype id through every order of these
steps: create, prepare a version, upload, publish, which drops the oldest
version past those a prototype keeps, delete, sweep the files of a deleted
prototype, sweep a content that no version uses. TLC checks it with
`mise run model`, which is part of `mise run check`.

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
  running. `Removal.cfg` checks them, on fewer contents.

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
- `CheckWhileHeld`: a publication looks for its contents in the storage
  once it holds the row of the prototype, and the sweep removes a content
  while it holds that row. Without it (`CheckBeforeHeld.cfg`), the sweep
  removes a content between the look and the version that uses it.
- `WaitForClaims`: the sweep leaves a content alone until no upload target
  made by a preparation that named it can still work. Without it
  (`SweepClaimed.cfg`), an upload lands after the sweep forgot the content.
- `ClaimAllNamed`: preparing a version claims every content it names, those
  the storage already has too. Without it (`ClaimMissingOnly.cfg`), the
  sweep removes a content that the browser was just told not to send.

## Does a change touch it

It does when it changes what a step of the model stands for:

| Step | Code |
| --- | --- |
| Create | `src/application/create-prototype.ts`, `PrototypeRepository.insert`, which refuses the id of a row of `deleted_prototypes`, and a space that is gone |
| Prepare, Expire | `src/application/prepare-version.ts`, `PrototypeVersionRepository.claim`, `PrototypeFileStore.uploadTarget`, `LIMITS.uploadTime`. The contents are claimed, in rows of `loose_contents`, before the storage is asked which it has. The time of a claim and of a target is counted from an instant read before the prototype is looked for, so a target made late stops working no later |
| Upload | the storage itself, which asks the database nothing |
| Publish | `src/application/publish-version.ts`, `PrototypeVersionRepository.publish`: one transaction holds the row of the prototype, asks the storage whether it has the contents, stores the version, drops those past `LIMITS.versionsPerPrototype` and writes their contents in `loose_contents`. It stores nothing for a prototype that is gone |
| Delete | `src/application/delete-prototype.ts`, `PrototypeRepository.delete`: one transaction removes the rows, those of `loose_contents` too, and writes the row of `deleted_prototypes`, with an instant asked for once the prototype is held. `src/application/delete-space.ts`, `SpaceRepository.delete`: the same step for every prototype of a space at once, in one transaction with the rows of the space, through `removePrototypes` in `src/adapters/postgres/prototype-removal.ts`, which both deletions share |
| SweepDeleted | `src/application/sweep.ts`, `PrototypeRepository.sweep`, `PrototypeFileStore.removeAll`, `sweptSince` and `LIMITS.sweepMargin`: one transaction for each deletion holds its row while the files go, then removes the row |
| SweepLoose, SweepLooseFails | `src/application/sweep.ts`, `PrototypeVersionRepository.sweep`, `PrototypeFileStore.remove`, `sweptSince`: one transaction holds the row of a prototype, reads the rows of `loose_contents` that are due and whether a version uses each, has the storage remove those that none uses, then removes the rows. Nothing but the two sweeps removes files. `src/composition/sweep.ts` is the command that runs them |

Each step of the model is one indivisible step. A change that splits one, for
instance a deletion that removes the rows and writes the row of files to
delete in two transactions, or a publication that asks the storage before it
holds the prototype, is a change to the model first.

Last confirmed when the versions a prototype keeps were bounded, on top of
commit `15f03c2`. Move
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

One prototype id, three contents, two versions kept, and a design: nothing
ties the TypeScript to the model but this skill and review. The model has
no clock: the sweep waits the upload time and `LIMITS.sweepMargin`, for
clocks that differ, for the end of the transaction of a deletion, and for
an upload that began just in time. An upload that takes longer than the
margin to finish still lands after the sweep, and nothing finds it. It says
nothing of reading a file while its prototype is being deleted or its
version dropped, of an object put under the id of a prototype by other
means than an upload target, or of what was uploaded before contents were
claimed.
