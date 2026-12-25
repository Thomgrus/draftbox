---------------------------- MODULE Deletion ----------------------------
(* Deleting a prototype, which lives in two places that share no        *)
(* transaction: its rows in the database and its files in the storage.  *)
(* One prototype id is followed through every order of the steps below. *)
(* Deleting a space is deleting each of its prototypes this way.        *)

CONSTANTS
    \* The sweep leaves a deleted prototype alone until no upload
    \* target made for it can still work.
    WaitForTargets,
    \* An id is not given to a new prototype while files of the one
    \* that had it are still to be deleted.
    RefuseTakenId

VARIABLES
    proto,      \* whether the database has the prototype
    published,  \* whether it has a version, whose files are to be read
    todo,       \* whether the database says its files are to be deleted
    stored,     \* whether the storage has files under its id
    target      \* whether an upload target made for it still works

vars == <<proto, published, todo, stored, target>>

Init ==
    /\ proto = "absent"
    /\ published = FALSE
    /\ todo = FALSE
    /\ stored = FALSE
    /\ target = FALSE

\* CreatePrototype draws the id.
Create ==
    /\ proto = "absent"
    /\ RefuseTakenId => ~todo
    /\ proto' = "live"
    /\ UNCHANGED <<published, todo, stored, target>>

\* PrepareVersion hands out upload targets, good for the upload time.
Prepare ==
    /\ proto = "live"
    /\ target' = TRUE
    /\ UNCHANGED <<proto, published, todo, stored>>

\* A browser sends a file to a target. The storage asks the database
\* nothing: it takes the file as long as the target works.
Upload ==
    /\ target
    /\ stored' = TRUE
    /\ UNCHANGED <<proto, published, todo, target>>

\* The upload time has passed since the last target was made.
Expire ==
    /\ target
    /\ target' = FALSE
    /\ UNCHANGED <<proto, published, todo, stored>>

\* PublishVersion stores a version once its files are in the storage,
\* and only for a prototype the database still has.
Publish ==
    /\ proto = "live"
    /\ stored
    /\ published' = TRUE
    /\ UNCHANGED <<proto, todo, stored, target>>

\* DeletePrototype, one transaction: the rows go, and a row says that
\* the files are to be deleted.
Delete ==
    /\ proto = "live"
    /\ proto' = "absent"
    /\ published' = FALSE
    /\ todo' = TRUE
    /\ UNCHANGED <<stored, target>>

\* Right after the transaction the files are removed, when the storage
\* answers. The row stays.
CleanNow ==
    /\ todo
    /\ stored' = FALSE
    /\ UNCHANGED <<proto, published, todo, target>>

\* The sweep removes the files again and then the row. A storage that
\* fails is a sweep that does not happen.
Sweep ==
    /\ todo
    /\ WaitForTargets => ~target
    /\ stored' = FALSE
    /\ todo' = FALSE
    /\ UNCHANGED <<proto, published, target>>

Next ==
    \/ Create \/ Prepare \/ Upload \/ Expire \/ Publish
    \/ Delete \/ CleanNow \/ Sweep

\* The sweep runs again and again, and time passes.
Spec == Init /\ [][Next]_vars /\ WF_vars(Sweep) /\ WF_vars(Expire)

TypeOK ==
    /\ proto \in {"absent", "live"}
    /\ published \in BOOLEAN
    /\ todo \in BOOLEAN
    /\ stored \in BOOLEAN
    /\ target \in BOOLEAN

\* The files of a version that can be read are in the storage.
PublishedFilesKept == (proto = "live" /\ published) => stored

\* Files of a prototype that is no more are known to the sweep.
LeftoversKnown == (proto = "absent" /\ stored) => todo

\* Files of a deleted prototype end up removed.
LeftoversRemoved == (proto = "absent") ~> (~stored \/ proto = "live")
=========================================================================
