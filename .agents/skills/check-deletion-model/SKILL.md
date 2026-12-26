---
name: check-deletion-model
description: Check a change against the TLA+ model of deleting a prototype (database rows and stored files, with no shared transaction). Use when a change touches creating or deleting a prototype or a space, preparing or publishing a version, upload targets or their lifetime, or the sweep of files to delete.
---

# Check the model of deleting a prototype

`model/Deletion.tla` follows one prototype id through every order of these
steps: create, prepare a version, upload, publish, delete, sweep. TLC checks it with `mise run model`, which is part of `mise run check`.

## What is checked

- **PublishedFilesKept.** The files of a version that can be read are in the
  storage. Broken, a live prototype answers with missing files.
- **LeftoversKnown.** Files of a prototype that is no more are known to the
  sweep. Broken, files stay in the storage for good and nothing finds them.
- **LeftoversRemoved.** Files of a deleted prototype end up removed, as long
  as the sweep keeps running.

Two rules of the design make them hold, and `model/check.ts` checks that the
model breaks without each:

- `WaitForTargets`: the sweep leaves a deleted prototype alone until no upload
  target made for it can still work (`LIMITS.uploadTime` after the deletion).
  Without it (`SweepAtOnce.cfg`), an upload lands after the sweep.
- `RefuseTakenId`: an id is not given to a new prototype while files of the
  one that had it are still to be deleted. Without it (`IdTakenAgain.cfg`),
  the new prototype loses its files to the sweep of the old one.

## Does a change touch it

It does when it changes what a step of the model stands for:

| Step | Code |
| --- | --- |
| Create | `src/application/create-prototype.ts`, `PrototypeRepository.insert`, which refuses the id of a row of `deleted_prototypes`, and a space that is gone |
| Prepare, Expire | `src/application/prepare-version.ts`, `PrototypeFileStore.uploadTarget`, `LIMITS.uploadTime`. The time of a target is counted from an instant read before the prototype is looked for, so a target made late stops working no later |
| Upload | the storage itself, which asks the database nothing |
| Publish | `src/application/publish-version.ts`, `PrototypeVersionRepository.publish`, which stores nothing for a prototype that is gone |
| Delete | `src/application/delete-prototype.ts`, `PrototypeRepository.delete`: one transaction removes the rows and writes the row of `deleted_prototypes`, with an instant asked for once the prototype is held. `src/application/delete-space.ts`, `SpaceRepository.delete`: the same step for every prototype of a space at once, in one transaction with the rows of the space, through `removePrototypes` in `src/adapters/postgres/prototype-removal.ts`, which both deletions share |
| Sweep | `src/application/sweep.ts`, `PrototypeRepository.sweep`, `PrototypeFileStore.removeAll`, `sweptSince` and `LIMITS.sweepMargin`: one transaction for each deletion holds its row while the files go, then removes the row. Nothing else removes files. `src/composition/sweep.ts` is the command that runs it |

Each step of the model is one indivisible step. A change that splits one, for
instance a deletion that removes the rows and writes the row of files to
delete in two transactions, is a change to the model first.

Last confirmed when the deletion of a space was written, on top of commit
`1c55d49`. Move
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

- `Deletion` reports a violation: replay the steps TLC lists in the code. If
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

One prototype id, one set of files, and a design: nothing ties the TypeScript
to the model but this skill and review. The model has no clock: the sweep
waits the upload time and `LIMITS.sweepMargin`, for clocks that differ, for
the end of the transaction of a deletion, and for an upload that began just
in time. An upload that takes longer than the margin to finish still lands
after the sweep, and nothing finds it. It says nothing of reading a file
while its prototype is being deleted, or of contents no version uses any
more.
