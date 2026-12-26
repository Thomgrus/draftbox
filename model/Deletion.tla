---------------------------- MODULE Deletion ----------------------------
(* Removing what a prototype no longer needs, which lives in two places *)
(* that share no transaction: its rows in the database and its files in *)
(* the storage. A prototype that is deleted loses all of its files. One *)
(* that keeps only its latest versions loses the contents that none of  *)
(* those it keeps uses. One prototype id is followed through every      *)
(* order of the steps below. Deleting a space is deleting each of its   *)
(* prototypes this way.                                                 *)
EXTENDS Naturals, Sequences

CONSTANTS
    \* The contents a version can be made of. The storage keeps a content
    \* once for a prototype, whichever of its versions use it.
    Contents,
    \* How many versions a prototype keeps.
    Kept,
    \* The sweep leaves a deleted prototype alone until no upload
    \* target made for it can still work.
    WaitForTargets,
    \* An id is not given to a new prototype while files of the one
    \* that had it are still to be deleted.
    RefuseTakenId,
    \* What a publication removes from the storage of the version it
    \* drops: "nothing", which leaves it to the sweep, the contents that
    \* no version it keeps uses ("unused"), or all of them ("all").
    TrimRemoves,
    \* A publication looks for its contents in the storage while it
    \* holds the prototype, as the sweep does while it removes some.
    CheckWhileHeld,
    \* The sweep leaves a content alone while a version being prepared
    \* names it.
    WaitForClaims,
    \* Preparing a version claims every content it names, those the
    \* storage already has as well as those to upload.
    ClaimAllNamed

VARIABLES
    proto,      \* whether the database has the prototype
    versions,   \* the contents of each version it keeps, the latest last
    todo,       \* whether the database says its files are to be deleted
    stored,     \* the contents the storage has under its id
    claimed,    \* the contents a version prepared less than the upload
                \* time ago names: a target for them may still work
    loose,      \* the contents the database says the sweep is to look at
    told,       \* the contents a browser was told the storage has, or
                \* sent there, less than the upload time ago
    seen        \* the contents a publication under way found in the
                \* storage before it held the prototype

vars == <<proto, versions, todo, stored, claimed, loose, told, seen>>

Manifests == (SUBSET Contents) \ {{}}

Used(c) == \E i \in 1..Len(versions) : c \in versions[i]

Init ==
    /\ proto = "absent"
    /\ versions = <<>>
    /\ todo = FALSE
    /\ stored = {}
    /\ claimed = {}
    /\ loose = {}
    /\ told = {}
    /\ seen = {}

\* CreatePrototype draws the id.
Create ==
    /\ proto = "absent"
    /\ RefuseTakenId => ~todo
    /\ proto' = "live"
    /\ UNCHANGED <<versions, todo, stored, claimed, loose, told, seen>>

\* PrepareVersion writes down the contents it claims, then hands out
\* upload targets for those the storage lacks, good for the upload time,
\* and tells the browser that the storage has the others.
Prepare(m) ==
    /\ proto = "live"
    /\ LET named == IF ClaimAllNamed THEN m ELSE m \ stored IN
        /\ claimed' = claimed \union named
        /\ loose' = loose \union named
    /\ told' = told \union (m \intersect stored)
    /\ UNCHANGED <<proto, versions, todo, stored, seen>>

\* A browser sends a content to a target. The storage asks the database
\* nothing: it takes the content as long as the target works.
Upload(c) ==
    /\ c \in claimed
    /\ stored' = stored \union {c}
    /\ told' = IF proto = "live" THEN told \union {c} ELSE told
    /\ UNCHANGED <<proto, versions, todo, claimed, loose, seen>>

\* The upload time has passed since a content was last claimed.
Expire(c) ==
    /\ c \in claimed \union told
    /\ claimed' = claimed \ {c}
    /\ told' = told \ {c}
    /\ UNCHANGED <<proto, versions, todo, stored, loose, seen>>

\* A publication that does not hold the prototype finds a content in
\* the storage. Nothing bounds how long it then takes to store.
See(c) ==
    /\ ~CheckWhileHeld
    /\ proto = "live"
    /\ c \in stored
    /\ seen' = seen \union {c}
    /\ UNCHANGED <<proto, versions, todo, stored, claimed, loose, told>>

\* PublishVersion stores a version once its contents are in the storage,
\* and only for a prototype the database still has. Past the versions a
\* prototype keeps, the same transaction drops the oldest.
Publish(m) ==
    /\ proto = "live"
    /\ m \subseteq (IF CheckWhileHeld THEN stored ELSE seen)
    \* The files of the latest version make no new version.
    /\ IF versions = <<>> THEN TRUE ELSE versions[Len(versions)] # m
    /\ LET all == Append(versions, m)
           over == Len(all) > Kept
           dropped == IF over THEN Head(all) ELSE {}
           kept == IF over THEN Tail(all) ELSE all
           unused ==
               {c \in dropped : \A i \in 1..Len(kept) : c \notin kept[i]}
       IN
        /\ versions' = kept
        /\ loose' =
            IF TrimRemoves = "nothing" THEN loose \union dropped ELSE loose
        /\ stored' =
            CASE TrimRemoves = "nothing" -> stored
              [] TrimRemoves = "unused" -> stored \ unused
              [] TrimRemoves = "all" -> stored \ dropped
    /\ UNCHANGED <<proto, todo, claimed, told, seen>>

\* DeletePrototype, one transaction: the rows go, and a row says that
\* the files are to be deleted.
Delete ==
    /\ proto = "live"
    /\ proto' = "absent"
    /\ versions' = <<>>
    /\ todo' = TRUE
    /\ loose' = {}
    /\ told' = {}
    /\ seen' = {}
    /\ UNCHANGED <<stored, claimed>>

\* The sweep, and nothing else, removes the files of a deleted prototype
\* and then the row. A storage that fails is a sweep that does not
\* happen.
SweepDeleted ==
    /\ todo
    /\ WaitForTargets => claimed = {}
    /\ stored' = {}
    /\ todo' = FALSE
    /\ UNCHANGED <<proto, versions, claimed, loose, told, seen>>

\* The sweep looks at a content while it holds the prototype: it removes
\* one that no version uses from the storage, and then forgets it
\* either way.
SweepLoose(c) ==
    /\ proto = "live"
    /\ c \in loose
    /\ WaitForClaims => c \notin claimed
    /\ stored' = IF Used(c) THEN stored ELSE stored \ {c}
    /\ loose' = loose \ {c}
    /\ UNCHANGED <<proto, versions, todo, claimed, told, seen>>

\* The same, when the sweep fails once the storage has removed the
\* content: the database goes on saying that it is to be looked at.
SweepLooseFails(c) ==
    /\ proto = "live"
    /\ c \in loose
    /\ WaitForClaims => c \notin claimed
    /\ ~Used(c)
    /\ c \in stored
    /\ stored' = stored \ {c}
    /\ UNCHANGED <<proto, versions, todo, claimed, loose, told, seen>>

Next ==
    \/ Create \/ Delete \/ SweepDeleted
    \/ \E m \in Manifests : Prepare(m) \/ Publish(m)
    \/ \E c \in Contents :
        Upload(c) \/ Expire(c) \/ See(c) \/ SweepLoose(c)
            \/ SweepLooseFails(c)

\* The sweep runs again and again, and time passes. A content that is
\* claimed again and again is not claimed for ever: the sweep gets to
\* it between two claims.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(SweepDeleted)
    /\ \A c \in Contents : WF_vars(Expire(c)) /\ SF_vars(SweepLoose(c))

TypeOK ==
    /\ proto \in {"absent", "live"}
    /\ versions \in Seq(Manifests)
    /\ Len(versions) <= Kept
    /\ todo \in BOOLEAN
    /\ stored \subseteq Contents
    /\ claimed \subseteq Contents
    /\ loose \subseteq Contents
    /\ told \subseteq Contents
    /\ seen \subseteq Contents

\* The files of a version that can be read are in the storage.
PublishedFilesKept ==
    proto = "live" => \A i \in 1..Len(versions) : versions[i] \subseteq stored

\* Files of a prototype that is no more are known to the sweep.
LeftoversKnown == (proto = "absent" /\ stored # {}) => todo

\* A content that no version uses is known to the sweep.
UnusedKnown ==
    proto = "live" => \A c \in stored : Used(c) \/ c \in loose

\* What a browser was told the storage has is there for the publication
\* that follows.
ToldKept == proto = "live" => told \subseteq stored

\* Files of a deleted prototype end up removed.
LeftoversRemoved == (proto = "absent") ~> (stored = {} \/ proto = "live")

\* A content that no version uses ends up removed, unless a version
\* comes to use it or the prototype goes.
UnusedRemoved ==
    \A c \in Contents :
        (proto = "live" /\ c \in stored /\ ~Used(c))
            ~> (c \notin stored \/ Used(c) \/ proto = "absent")
=========================================================================
