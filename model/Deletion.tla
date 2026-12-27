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
    \* A publication stores nothing when the sweep has finished removing
    \* a content of the prototype since before it looked at the storage.
    CheckRemovals,
    \* A publication stores no version that names a content the sweep
    \* is removing.
    CheckMarks,
    \* The sweep leaves a content alone while a version being prepared
    \* names it.
    WaitForClaims,
    \* Preparing a version claims every content it names, those the
    \* storage already has as well as those to upload.
    ClaimAllNamed,
    \* Nothing is prepared with a content the sweep is removing.
    RefuseMarked,
    \* The storage removes a content only while the database says the
    \* sweep is removing it. Before each lot of requests, a sweep asks
    \* the database whether the contents are still its own to remove
    \* and have been for less than its send time, by the clock of the
    \* database, by which another sweep takes them over once its removal
    \* time is over. What is left to assume: the requests of one lot do
    \* not leave minutes after that answer, the storage does what it
    \* received within the time between the two, or never, and the clock
    \* of the database is not set forward by as much while the requests
    \* of one lot are on their way.
    RemoveOnlyMarked

VARIABLES
    proto,      \* whether the database has the prototype
    versions,   \* the contents of each version it keeps, the latest last
    todo,       \* whether the database says its files are to be deleted
    stored,     \* the contents the storage has under its id
    claimed,    \* the contents a version prepared less than the upload
                \* time ago names: a target for them may still work
    loose,      \* the contents the database says the sweep is to look at
    marked,     \* those of them it says the sweep is removing
    asked,      \* the contents the sweep ever asked the storage to remove
    told,       \* the contents a browser was told the storage has, or
                \* sent there, less than the upload time ago
    look        \* a publication under way: its contents, those it found
                \* in the storage, and whether the sweep has finished no
                \* removal since it began

vars ==
    <<proto, versions, todo, stored, claimed, loose, marked, asked, told,
      look>>

Manifests == (SUBSET Contents) \ {{}}

None == [files |-> {}, seen |-> {}, fresh |-> FALSE]

Used(c) == \E i \in 1..Len(versions) : c \in versions[i]

Init ==
    /\ proto = "absent"
    /\ versions = <<>>
    /\ todo = FALSE
    /\ stored = {}
    /\ claimed = {}
    /\ loose = {}
    /\ marked = {}
    /\ asked = {}
    /\ told = {}
    /\ look = None

\* CreatePrototype draws the id.
Create ==
    /\ proto = "absent"
    /\ RefuseTakenId => ~todo
    /\ proto' = "live"
    /\ UNCHANGED
        <<versions, todo, stored, claimed, loose, marked, asked, told, look>>

\* PrepareVersion writes down the contents it claims, in one
\* transaction, before it asks the storage anything.
Prepare(m) ==
    /\ proto = "live"
    /\ RefuseMarked => m \intersect marked = {}
    /\ LET named == IF ClaimAllNamed THEN m ELSE m \ stored IN
        /\ claimed' = claimed \union named
        /\ loose' = loose \union named
    \* A preparation that claims only what is to upload has asked the
    \* storage first.
    /\ told' = IF ClaimAllNamed THEN told ELSE told \union (m \intersect stored)
    /\ UNCHANGED <<proto, versions, todo, stored, marked, asked, look>>

\* PrepareVersion then asks the storage, with no transaction open, and
\* tells the browser not to send a content it has.
Tell(c) ==
    /\ proto = "live"
    /\ c \in claimed
    /\ c \in stored
    /\ told' = told \union {c}
    /\ UNCHANGED
        <<proto, versions, todo, stored, claimed, loose, marked, asked, look>>

\* A browser sends a content to a target, or the application does for an
\* agent. The storage asks the database nothing: it takes the content as
\* long as the target works.
Upload(c) ==
    /\ c \in claimed
    /\ stored' = stored \union {c}
    /\ told' = IF proto = "live" THEN told \union {c} ELSE told
    /\ UNCHANGED
        <<proto, versions, todo, claimed, loose, marked, asked, look>>

\* The upload time has passed since a content was last claimed.
Expire(c) ==
    /\ c \in claimed \union told
    /\ claimed' = claimed \ {c}
    /\ told' = told \ {c}
    /\ UNCHANGED <<proto, versions, todo, stored, loose, marked, asked, look>>

\* What storing a version does: past the versions a prototype keeps,
\* the same transaction drops the oldest.
Store(m) ==
    LET all == Append(versions, m)
        over == Len(all) > Kept
        dropped == IF over THEN Head(all) ELSE {}
        kept == IF over THEN Tail(all) ELSE all
        unused == {c \in dropped : \A i \in 1..Len(kept) : c \notin kept[i]}
    IN
    \* The files of the latest version make no new version.
    IF versions # <<>> /\ versions[Len(versions)] = m
    THEN UNCHANGED <<versions, loose, stored>>
    ELSE
        /\ versions' = kept
        /\ loose' =
            IF TrimRemoves = "nothing" THEN loose \union dropped ELSE loose
        /\ stored' =
            CASE TrimRemoves = "nothing" -> stored
              [] TrimRemoves = "unused" -> stored \ unused
              [] TrimRemoves = "all" -> stored \ dropped

\* PublishVersion begins: it reads what tells the removals the sweep
\* has finished apart.
Begin(m) ==
    /\ proto = "live"
    /\ look = None
    /\ look' = [files |-> m, seen |-> {}, fresh |-> TRUE]
    /\ UNCHANGED
        <<proto, versions, todo, stored, claimed, loose, marked, asked, told>>

\* It asks the storage for a content, with no transaction open. Nothing
\* bounds how long it then takes to store its version.
See(c) ==
    /\ c \in look.files
    /\ c \in stored
    /\ look' = [look EXCEPT !.seen = @ \union {c}]
    /\ UNCHANGED
        <<proto, versions, todo, stored, claimed, loose, marked, asked, told>>

\* It stores its version, in one transaction, once it found every
\* content, and only for a prototype the database still has.
Publish ==
    /\ look # None
    /\ proto = "live"
    /\ look.files \subseteq look.seen
    /\ CheckRemovals => look.fresh
    /\ CheckMarks => look.files \intersect marked = {}
    /\ Store(look.files)
    /\ look' = None
    /\ UNCHANGED <<proto, todo, claimed, marked, asked, told>>

\* It is refused, or given up.
Refuse ==
    /\ look # None
    /\ look' = None
    /\ UNCHANGED
        <<proto, versions, todo, stored, claimed, loose, marked, asked, told>>

\* Another publication, from its beginning to its end with nothing in
\* between.
PublishAtOnce(m) ==
    /\ proto = "live"
    /\ m \subseteq stored
    /\ CheckMarks => m \intersect marked = {}
    /\ Store(m)
    /\ UNCHANGED <<proto, todo, claimed, marked, asked, told, look>>

\* DeletePrototype, one transaction: the rows go, and a row says that
\* the files are to be deleted. A publication under way ends there:
\* what tells the removals apart is never given to another prototype.
Delete ==
    /\ proto = "live"
    /\ proto' = "absent"
    /\ versions' = <<>>
    /\ todo' = TRUE
    /\ loose' = {}
    /\ marked' = {}
    /\ told' = {}
    /\ look' = None
    /\ UNCHANGED <<stored, claimed, asked>>

\* The sweep, and nothing else, removes the files of a deleted prototype
\* and then the row. A storage that fails is a sweep that does not
\* happen.
SweepDeleted ==
    /\ todo
    /\ WaitForTargets => claimed = {}
    /\ stored' = {}
    /\ todo' = FALSE
    /\ UNCHANGED
        <<proto, versions, claimed, loose, marked, asked, told, look>>

\* The sweep looks at a content, in one transaction: it forgets one that
\* a version uses, and says that it is removing one that none uses.
Mark(c) ==
    /\ proto = "live"
    /\ c \in loose \ marked
    /\ WaitForClaims => c \notin claimed
    /\ IF Used(c)
       THEN loose' = loose \ {c} /\ UNCHANGED <<marked, asked>>
       ELSE
        /\ marked' = marked \union {c}
        /\ asked' = IF RemoveOnlyMarked THEN asked ELSE asked \union {c}
        /\ UNCHANGED loose
    /\ UNCHANGED <<proto, versions, todo, stored, claimed, told, look>>

\* The storage removes a content the sweep asked it to, with no
\* transaction open: once, again when a sweep takes over the work of
\* one that did not end, or late.
Remove(c) ==
    /\ c \in marked \union asked
    /\ c \in stored
    /\ stored' = stored \ {c}
    /\ UNCHANGED
        <<proto, versions, todo, claimed, loose, marked, asked, told, look>>

\* The sweep forgets a content the storage has removed, in one
\* transaction, which tells this removal apart from now on.
Forget(c) ==
    /\ c \in marked \ stored
    /\ marked' = marked \ {c}
    /\ loose' = loose \ {c}
    /\ look' = IF look = None THEN None ELSE [look EXCEPT !.fresh = FALSE]
    /\ UNCHANGED <<proto, versions, todo, stored, claimed, asked, told>>

Next ==
    \/ Create \/ Delete \/ SweepDeleted \/ Publish \/ Refuse
    \/ \E m \in Manifests : Prepare(m) \/ Begin(m) \/ PublishAtOnce(m)
    \/ \E c \in Contents :
        Tell(c) \/ Upload(c) \/ Expire(c) \/ See(c) \/ Mark(c)
            \/ Remove(c) \/ Forget(c)

\* The sweep runs again and again, and time passes. A content that is
\* claimed again and again is not claimed for ever: the sweep gets to
\* it between two claims.
Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(SweepDeleted)
    /\ \A c \in Contents :
        /\ WF_vars(Expire(c))
        /\ SF_vars(Mark(c))
        /\ WF_vars(Remove(c))
        /\ WF_vars(Forget(c))

TypeOK ==
    /\ proto \in {"absent", "live"}
    /\ versions \in Seq(Manifests)
    /\ Len(versions) <= Kept
    /\ todo \in BOOLEAN
    /\ stored \subseteq Contents
    /\ claimed \subseteq Contents
    /\ loose \subseteq Contents
    /\ marked \subseteq loose
    /\ asked \subseteq Contents
    /\ told \subseteq Contents
    /\ look.files \subseteq Contents
    /\ look.seen \subseteq look.files
    /\ look.fresh \in BOOLEAN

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
