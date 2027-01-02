-------------------------- MODULE Authorization --------------------------
(* What an agent may do for someone through /mcp, and how it comes to   *)
(* hold the tokens for it. One person, who owns one space, is followed  *)
(* through every order of the steps below, with two parties that run    *)
(* software of their own: the agent the person means to connect, and a  *)
(* rogue, which has a client of its own, starts requests under either   *)
(* name, and takes a code or a refresh token of the agent. A grant is   *)
(* what one approval gives one client. A call to /mcp is no step: it    *)
(* changes nothing that is followed here, so the model says in which    *)
(* states one would be answered.                                        *)
EXTENDS Naturals

CONSTANTS
    \* How many approvals are followed, and how many refresh tokens one
    \* grant gives one after the other before it has to be asked again.
    MaxGrants,
    MaxGen,
    \* How many requests of one party read the same code before any of
    \* them uses it up.
    MaxReads,
    \* Whether the rogue gets at what the agent holds, and the agent at
    \* what the rogue hands it.
    Theft,
    \* A code is exchanged only with the verifier of the request it
    \* answers, which no one but the party that began it has.
    Pkce,
    \* A code that was exchanged is refused, and ends its grant.
    CodeOnce,
    \* What becomes of a refresh token once used: "detect" replaces it
    \* and ends the grant when the old one comes back, "rotate" replaces
    \* it and only refuses the old one, "keep" lets it be used again.
    Refresh,
    \* Using a code or a refresh token up is one write that fails when
    \* another request used it first, whatever both read before.
    ConsumeOnce,
    \* A refresh token that was used stays known for as long as its
    \* grant lives.
    KeepUsed,
    \* /mcp answers only a token made for it.
    CheckAudience,
    \* /mcp reads what the person may do when the call comes, not what
    \* they could when they approved.
    RightsAtCall,
    \* An approval needs the session of the application at that moment.
    \* The authorization server has a session of its own, which outlives
    \* it.
    CheckSession,
    \* Each request is put to the person, whatever they approved before.
    AskEachTime,
    \* What the person revoking a grant removes: "all" is the grant and,
    \* with it, every code and token of it, which cannot be stored
    \* without it either. "grant" leaves them behind, "access" removes
    \* the access tokens and nothing else.
    Revokes,
    \* A ticket to publish leaves the database with its grant, and cannot
    \* be stored without it.
    TicketTied,
    \* A ticket ends no later than its grant.
    TicketEnds,
    \* The number of a proposal opens nothing without the session of the
    \* person it was made for.
    ConfirmNeedsSession,
    \* A proposal leaves the database in the one write that finds it there:
    \* of several answers to it, one counts.
    TakeOnce,
    \* A proposal leaves the database with its grant, and cannot be stored
    \* without it.
    ProposalTied,
    \* A proposal ends no later than its grant.
    ProposalEnds,
    \* A confirmation gives what the person may give when it comes, not what
    \* they could when it was proposed.
    RightsAtConfirm,
    \* /mcp does not look at the cookie of a session.
    McpBearerOnly,
    \* The routes of the browser do not look at a token.
    ApiCookieOnly,
    \* What the end of a session does to the grants of the person:
    \* "nothing", or "grants", which ends them all.
    SessionEnds

VARIABLES
    session,    \* whether the person has a session of the application
    rights,     \* what the person may do in the space right now
    grant,      \* what each approval gave, to which request
    state,      \* whether the database has each grant
    over,       \* the grants the person revoked, and those that came to
                \* their end
    code,       \* the code of each grant, as the database has it
    uses,       \* how many times it was exchanged
    took,       \* the parties it was exchanged by
    refresh,    \* the refresh tokens of each grant, as the database has
                \* them
    first,      \* the party each refresh token was first presented by
    split,      \* the grants one refresh token of which two parties
                \* presented: one of them took it from the other
    access,     \* the access tokens the database has: grant and holder
    tickets,    \* the tickets to publish the database has, each good:
                \* the grant and the party it was given to
    proposal,   \* the one access proposed under each grant: "none" before,
                \* who proposed it while the database has it, "gone" once it
                \* was answered or is over
    opened,     \* how many confirmations read the proposal of each grant,
                \* found it good, and have not answered it yet
    unasked,    \* the grants whose proposal gave access once it was gone
    knows,      \* the codes (0) and refresh tokens (1 and up) a party has
    reading,    \* how many requests of each party to the token endpoint
                \* read the code of each grant, found it good, and have
                \* not used it up yet
    flight      \* the refresh token of a request to the token endpoint
                \* that was read and found good, and not yet used up

vars ==
    <<session, rights, grant, state, over, code, uses,
      took, refresh, first, split, access, tickets, proposal, opened,
      unasked, knows, reading, flight>>

Parties == {"agent", "rogue"}
\* "use" stands for reading and publishing.
Scopes == {"use"}
Actions == Scopes \union {"share", "make-public"}
\* "other" is any resource that is not /mcp.
Resources == {"mcp", "other"}
Grants == 1..MaxGrants
Gens == 1..MaxGen

NoGrant ==
    [by |-> "none", client |-> "none", scope |-> {}, aud |-> "none",
     approved |-> FALSE, signedIn |-> FALSE]
Idle == <<0, 0>>

Init ==
    /\ session = FALSE
    /\ rights = Actions
    /\ grant = [g \in Grants |-> NoGrant]
    /\ state = [g \in Grants |-> "none"]
    /\ over = {}
    /\ code = [g \in Grants |-> "none"]
    /\ uses = [g \in Grants |-> 0]
    /\ took = [g \in Grants |-> {}]
    /\ refresh = [g \in Grants |-> [n \in Gens |-> "none"]]
    /\ first = [g \in Grants |-> [n \in Gens |-> "none"]]
    /\ split = {}
    /\ access = {}
    /\ tickets = {}
    /\ proposal = [g \in Grants |-> "none"]
    /\ opened = [g \in Grants |-> 0]
    /\ unasked = {}
    /\ knows = [p \in Parties |-> {}]
    /\ reading = [g \in Grants |-> [p \in Parties |-> 0]]
    /\ flight = [p \in Parties |-> Idle]

Free == {g \in Grants : state[g] = "none"}
Given == Grants \ Free

\* A proposal that was made is no more: it was answered, or is over.
Spent(g) == [proposal EXCEPT ![g] = IF @ \in Parties THEN "gone" ELSE @]

\* The grant, its code, its tokens, its tickets and its proposals leave the
\* database together.
Wipe(gone) ==
    /\ state' = [g \in Grants |-> IF g \in gone THEN "gone" ELSE state[g]]
    /\ code' = [g \in Grants |-> IF g \in gone THEN "none" ELSE code[g]]
    /\ refresh' =
        [g \in Grants |->
            IF g \in gone THEN [n \in Gens |-> "none"] ELSE refresh[g]]
    /\ access' = {t \in access : t[1] \notin gone}
    /\ tickets' =
        IF TicketTied THEN {t \in tickets : t[1] \notin gone} ELSE tickets
    /\ proposal' =
        IF ProposalTied
            THEN [g \in Grants |->
                IF g \in gone THEN Spent(g)[g] ELSE proposal[g]]
            ELSE proposal

SignIn ==
    /\ ~session
    /\ session' = TRUE
    /\ UNCHANGED
        <<rights, grant, state, over, code, uses, took, refresh, first,
          split, access, tickets, proposal, knows, reading, flight,
          opened, unasked>>

\* The person signs out, or the session reaches its end.
SignOut ==
    /\ session
    /\ session' = FALSE
    /\ IF SessionEnds = "grants"
        THEN Wipe({g \in Grants : state[g] = "live"})
        ELSE UNCHANGED <<state, code, refresh, access, tickets, proposal>>
    /\ UNCHANGED
        <<rights, grant, over, uses, took, first, split, knows, reading,
          flight, opened, unasked>>

\* The space is deleted, or the person is no longer among those who may
\* create: nothing is left of what they could do there.
Lose ==
    /\ rights # {}
    /\ rights' = {}
    /\ UNCHANGED
        <<session, grant, state, over, code, uses, took, refresh, first,
          split, access, tickets, proposal, knows, reading, flight,
          opened, unasked>>

\* A request a party sends the browser of the person to the
\* authorization endpoint with. A client proves nothing of who it is: the
\* rogue names the client of the agent as well as its own, and has the
\* answer sent to itself, since that client takes its answers on the
\* machine it runs on, at any port.
Request(p, c, r) ==
    /\ c = "agent" => r = "mcp"
    /\ p = "agent" => c = "agent"

\* The authorization server keeps a session of its own from the first
\* approval on, which outlives the one of the application.
SignedIn == IF CheckSession THEN session ELSE session \/ Given # {}

\* The authorization server stores a grant and sends its code to the
\* party that began the request.
Issue(p, c, s, r, approved) ==
    /\ Free # {}
    /\ LET g == CHOOSE f \in Free : \A h \in Free : f <= h IN
        /\ grant' =
            [grant EXCEPT ![g] =
                [by |-> p, client |-> c, scope |-> s, aud |-> r,
                 approved |-> approved, signedIn |-> session]]
        /\ state' = [state EXCEPT ![g] = "live"]
        /\ code' = [code EXCEPT ![g] = "fresh"]
        /\ knows' = [knows EXCEPT ![p] = @ \union {<<g, 0>>}]
    /\ UNCHANGED
        <<session, rights, over, uses, took, refresh, first, split,
          access, tickets, proposal, reading, flight, opened, unasked>>

\* Whoever is at the browser approves a request. The person approves
\* what they began with their agent, and a client that shows its own
\* name.
Approve(p, c, r) ==
    /\ Request(p, c, r)
    /\ SignedIn
    /\ p = "agent" \/ c = "rogue"
    /\ Issue(
        p, c, IF RightsAtCall THEN Scopes ELSE Scopes \intersect rights,
        r, TRUE)

\* The authorization server answers by itself a request that a grant it
\* has for the same client already covers. The person agreed to it only
\* if they gave that grant to the party that now asks.
Remembered(p, c, r) ==
    LET covering ==
            {g \in Grants :
                /\ state[g] = "live"
                /\ grant[g].client = c
                /\ grant[g].aud = r
                /\ Scopes \subseteq grant[g].scope}
    IN
    /\ ~AskEachTime
    /\ Request(p, c, r)
    /\ SignedIn
    /\ covering # {}
    /\ Issue(
        p, c, Scopes, r,
        \E g \in covering : grant[g].by = p /\ grant[g].approved)

\* The person removes an agent from those they connected.
Revoke(g) ==
    /\ state[g] = "live"
    /\ over' = over \union {g}
    /\ CASE Revokes = "all" -> Wipe({g})
         [] Revokes = "grant" ->
            /\ state' = [state EXCEPT ![g] = "gone"]
            /\ UNCHANGED <<code, refresh, access, tickets, proposal>>
         [] Revokes = "access" ->
            /\ access' = {t \in access : t[1] # g}
            /\ UNCHANGED <<state, code, refresh, tickets, proposal>>
    /\ UNCHANGED
        <<session, rights, grant, uses, took, first, split, knows,
          reading, flight, opened, unasked>>

\* A grant comes to its end. The codes and tokens of it end no later.
End(g) ==
    /\ state[g] = "live"
    /\ over' = over \union {g}
    /\ state' = [state EXCEPT ![g] = "gone"]
    /\ code' = [code EXCEPT ![g] = "none"]
    /\ refresh' = [refresh EXCEPT ![g] = [n \in Gens |-> "none"]]
    /\ access' = {t \in access : t[1] # g}
    /\ tickets' =
        IF TicketEnds THEN {t \in tickets : t[1] # g} ELSE tickets
    /\ proposal' = IF ProposalEnds THEN Spent(g) ELSE proposal
    /\ UNCHANGED
        <<session, rights, grant, uses, took, first, split, knows,
          reading, flight, opened, unasked>>

\* The rogue reads a code on its way to the agent, or a refresh token
\* where the agent keeps it, once.
Leak(g, n) ==
    /\ Theft
    /\ <<g, n>> \in knows["agent"] \ knows["rogue"]
    /\ \A t \in knows["rogue"] : grant[t[1]].by = "rogue"
    /\ knows' = [knows EXCEPT !["rogue"] = @ \union {<<g, n>>}]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, proposal, reading,
          flight, opened, unasked>>

\* The rogue has the agent take a code that answers a request of the
\* rogue.
Plant(g) ==
    /\ Theft
    /\ <<g, 0>> \in knows["rogue"] \ knows["agent"]
    /\ knows' = [knows EXCEPT !["agent"] = @ \union {<<g, 0>>}]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, proposal, reading,
          flight, opened, unasked>>

\* A party presents a refresh token, whatever the answer.
Presented(p, g, n) ==
    /\ first' =
        [first EXCEPT ![g][n] = IF @ = "none" THEN p ELSE @]
    /\ split' =
        IF first[g][n] \in Parties \ {p} THEN split \union {g} ELSE split

\* The token endpoint reads the code a party sends.
PresentCode(p, g) ==
    /\ reading[g][p] < MaxReads
    /\ <<g, 0>> \in knows[p]
    /\ state[g] = "live"
    /\ Pkce => p = grant[g].by
    /\ \/ /\ code[g] = "fresh" \/ (code[g] = "used" /\ ~CodeOnce)
          /\ reading' = [reading EXCEPT ![g][p] = @ + 1]
          /\ UNCHANGED <<state, code, refresh, access, tickets, proposal>>
       \/ /\ code[g] = "used"
          /\ CodeOnce
          /\ Wipe({g})
          /\ UNCHANGED reading
    /\ UNCHANGED
        <<session, rights, grant, over, uses, took, first, split, knows,
          flight, opened, unasked>>

\* The token endpoint uses the code up and stores the tokens.
FinishCode(p, g) ==
    /\ reading[g][p] > 0
    /\ reading' = [reading EXCEPT ![g][p] = @ - 1]
    /\ IF Revokes = "all" /\ state[g] # "live"
        THEN UNCHANGED
            <<state, code, refresh, access, tickets, proposal, uses,
              took, knows>>
        ELSE IF ConsumeOnce /\ CodeOnce /\ code[g] # "fresh"
        THEN
            /\ Wipe({g})
            /\ UNCHANGED <<uses, took, knows>>
        ELSE
            /\ code' = [code EXCEPT ![g] = "used"]
            /\ uses' = [uses EXCEPT ![g] = IF @ = 2 THEN 2 ELSE @ + 1]
            /\ took' = [took EXCEPT ![g] = @ \union {p}]
            /\ refresh' =
                [refresh EXCEPT ![g][1] = IF @ = "none" THEN "live" ELSE @]
            /\ access' = access \union {<<g, p>>}
            /\ knows' = [knows EXCEPT ![p] = @ \union {<<g, 1>>}]
            /\ UNCHANGED <<state, tickets, proposal>>
    /\ UNCHANGED
        <<session, rights, grant, over, first, split, flight, opened,
          unasked>>

\* The token endpoint reads the refresh token a party sends.
PresentRefresh(p, g, n) ==
    /\ flight[p] = Idle
    /\ <<g, n>> \in knows[p]
    /\ state[g] = "live"
    /\ \/ /\ refresh[g][n] = "live"
          /\ flight' = [flight EXCEPT ![p] = <<g, n>>]
          /\ UNCHANGED
                <<state, code, refresh, access, tickets, proposal, first,
                  split>>
       \/ /\ refresh[g][n] = "used"
          /\ Refresh = "detect"
          /\ Wipe({g})
          /\ Presented(p, g, n)
          /\ UNCHANGED flight
       \/ /\ refresh[g][n] = "none" \/ Refresh # "detect"
          /\ refresh[g][n] # "live"
          /\ Presented(p, g, n)
          /\ UNCHANGED
                <<state, code, refresh, access, tickets, proposal, flight>>
    /\ UNCHANGED
        <<session, rights, grant, over, uses, took, knows, reading,
          opened, unasked>>

\* The token endpoint uses the refresh token up and stores the tokens.
\* Two requests that each replace the same refresh token leave two that
\* work: the model gives them one name, having said that two parties
\* presented the one they replace.
FinishRefresh(p) ==
    LET g == flight[p][1]
        n == flight[p][2]
    IN
    /\ flight[p] # Idle
    /\ flight' = [flight EXCEPT ![p] = Idle]
    /\ IF Revokes = "all" /\ state[g] # "live"
        THEN UNCHANGED
            <<state, code, refresh, access, tickets, proposal, knows,
              first, split>>
        ELSE
            /\ Presented(p, g, n)
            /\ IF ConsumeOnce /\ Refresh # "keep" /\ refresh[g][n] # "live"
                THEN
                    /\ IF Refresh = "detect"
                        THEN Wipe({g})
                        ELSE UNCHANGED
                            <<state, code, refresh, access, tickets,
                              proposal>>
                    /\ UNCHANGED knows
                ELSE
                    /\ access' = access \union {<<g, p>>}
                    /\ IF Refresh = "keep"
                        THEN UNCHANGED <<refresh, knows>>
                        ELSE
                            /\ refresh' =
                                [refresh EXCEPT ![g] =
                                    [m \in Gens |->
                                        IF m = n THEN "used"
                                        ELSE IF m = n + 1 /\ @[m] = "none"
                                            THEN "live"
                                        ELSE @[m]]]
                            /\ knows' =
                                [knows EXCEPT ![p] =
                                    IF n < MaxGen
                                        THEN @ \union {<<g, n + 1>>}
                                        ELSE @]
                    /\ UNCHANGED <<state, code, tickets, proposal>>
    /\ UNCHANGED
        <<session, rights, grant, over, uses, took, reading, opened,
          unasked>>

\* The database forgets a refresh token that was used.
Forget(g, n) ==
    /\ ~KeepUsed
    /\ refresh[g][n] = "used"
    /\ refresh' = [refresh EXCEPT ![g][n] = "none"]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took, first,
          split, access, tickets, proposal, knows, reading, flight,
          opened, unasked>>

\* /mcp would answer this party doing this with a token of this grant.
TokenAnswers(p, g, a) ==
    /\ <<g, p>> \in access
    /\ a \in grant[g].scope
    /\ CheckAudience => grant[g].aud = "mcp"
    /\ RightsAtCall => a \in rights

\* A party asks /mcp for a ticket to publish one prototype, which it
\* hands to a program. "use" is all that a ticket opens.
Ticket(p, g) ==
    /\ TokenAnswers(p, g, "use")
    /\ tickets' = tickets \union {<<g, p>>}
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, proposal, knows, reading,
          flight, opened, unasked>>

\* A party has the application prepare giving someone access, which gives
\* nobody any: it is stored for the person to answer, and the party gets
\* the number of the page that asks them. One for each grant is followed.
\* "use" is enough to propose.
Propose(p, g) ==
    /\ TokenAnswers(p, g, "use")
    /\ proposal[g] = "none"
    /\ proposal' = [proposal EXCEPT ![g] = p]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, knows, reading,
          flight, opened, unasked>>

\* A confirmation of the person, on their browser, would find the proposal
\* good.
ConfirmAnswers(g) ==
    /\ proposal[g] \in Parties
    /\ session
    /\ RightsAtConfirm => "share" \in rights

\* The person confirms: the proposal leaves the database, and the access is
\* given.
Confirm(g) ==
    /\ TakeOnce
    /\ ConfirmAnswers(g)
    /\ proposal' = Spent(g)
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, knows, reading,
          flight, opened, unasked>>

\* The same in two steps, as it would be if the proposal were read, then
\* answered: the person confirms in two tabs, and may take the access back
\* between the two.
OpenConfirm(g) ==
    /\ ~TakeOnce
    /\ ConfirmAnswers(g)
    /\ opened[g] < 2
    /\ opened' = [opened EXCEPT ![g] = @ + 1]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, proposal, knows,
          reading, flight, unasked>>

FinishConfirm(g) ==
    /\ opened[g] > 0
    /\ opened' = [opened EXCEPT ![g] = @ - 1]
    /\ unasked' =
        IF proposal[g] \in Parties THEN unasked ELSE unasked \union {g}
    /\ proposal' = Spent(g)
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, knows, reading, flight>>

\* The person refuses a proposal, or its time is over.
Drop(g) ==
    /\ proposal[g] \in Parties
    /\ proposal' = Spent(g)
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, knows, reading,
          flight, opened, unasked>>

Next ==
    \/ SignIn
    \/ SignOut
    \/ Lose
    \/ \E p \in Parties, c \in Parties, r \in Resources :
        \/ Approve(p, c, r)
        \/ Remembered(p, c, r)
    \/ \E p \in Parties :
        \/ FinishRefresh(p)
        \/ \E g \in Grants :
            \/ PresentCode(p, g)
            \/ FinishCode(p, g)
            \/ Ticket(p, g)
            \/ Propose(p, g)
            \/ \E n \in Gens : PresentRefresh(p, g, n)
    \/ \E g \in Grants :
        \/ Revoke(g)
        \/ End(g)
        \/ Confirm(g)
        \/ OpenConfirm(g)
        \/ FinishConfirm(g)
        \/ Drop(g)
        \/ Plant(g)
        \/ \E n \in 0..MaxGen : Leak(g, n)
        \/ \E n \in Gens : Forget(g, n)

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ session \in BOOLEAN
    /\ rights \in {Actions, {}}
    /\ grant \in
        [Grants ->
            [by : Parties, client : Parties, scope : SUBSET Scopes,
             aud : Resources, approved : BOOLEAN, signedIn : BOOLEAN]
                \union {NoGrant}]
    /\ state \in [Grants -> {"none", "live", "gone"}]
    /\ over \subseteq Grants
    /\ code \in [Grants -> {"none", "fresh", "used"}]
    /\ uses \in [Grants -> 0..2]
    /\ took \in [Grants -> SUBSET Parties]
    /\ refresh \in [Grants -> [Gens -> {"none", "live", "used"}]]
    /\ first \in [Grants -> [Gens -> Parties \union {"none"}]]
    /\ split \subseteq Grants
    /\ access \subseteq Grants \X Parties
    /\ tickets \subseteq Grants \X Parties
    /\ proposal \in [Grants -> Parties \union {"none", "gone"}]
    /\ opened \in [Grants -> 0..2]
    /\ unasked \subseteq Grants
    /\ knows \in [Parties -> SUBSET (Grants \X (0..MaxGen))]
    /\ reading \in [Grants -> [Parties -> 0..MaxReads]]
    /\ flight \in [Parties -> (Grants \X Gens) \union {Idle}]

\* What takes a ticket would answer this party publishing with one of
\* this grant.
TicketAnswers(p, g, a) ==
    /\ <<g, p>> \in tickets
    /\ a = "use"
    /\ RightsAtCall => a \in rights

Answers(p, g, a) == TokenAnswers(p, g, a) \/ TicketAnswers(p, g, a)

\* A route of the browser would, were it to take the token or the ticket
\* for the person.
BrowserRouteAnswers(p, g, a) ==
    /\ ~ApiCookieOnly
    /\ <<g, p>> \in access \union tickets
    /\ a \in rights

\* The page of a proposal would give access to the party that proposed it,
\* were its number enough.
NumberAnswers(p, g) ==
    /\ ~ConfirmNeedsSession
    /\ proposal[g] = p
    /\ "share" \in rights

\* /mcp would answer a page of the rogue open in the browser of the
\* person, were it to take the cookie that comes with the request.
McpAnswersCookie == ~McpBearerOnly /\ session /\ rights # {}

\* A grant goes to a party the person approved a request of.
Approved == \A g \in Given : grant[g].approved

\* No grant is made on a browser the person no longer has a session in.
MadeSignedIn == \A g \in Given : grant[g].signedIn

CodeUsedOnce == \A g \in Grants : uses[g] <= 1

\* A code is exchanged by the party that began the request it answers.
CodeToStarter == \A g \in Given : took[g] \subseteq {grant[g].by}

\* A grant that the person revoked, or that came to its end, answers
\* nothing.
OverAnswersNothing ==
    \A p \in Parties, g \in Given, a \in Actions :
        Answers(p, g, a) => g \notin over

\* Once two parties have presented one refresh token of a grant, it
\* answers none but the party it was given to.
TakenAnswersNothing ==
    \A p \in Parties, g \in split, a \in Actions :
        Answers(p, g, a) => p = grant[g].by

\* /mcp answers only a token the person approved for it.
ForMcpOnly ==
    \A p \in Parties, g \in Given, a \in Actions :
        Answers(p, g, a) => grant[g].aud = "mcp"

\* An agent does nothing the person may not do at that moment.
WithinRights ==
    \A p \in Parties, g \in Given, a \in Actions :
        Answers(p, g, a) => a \in rights

\* No token, no ticket and no number of a proposal ever gives access to
\* someone else.
NeverShares ==
    \A p \in Parties, g \in Given :
        /\ ~Answers(p, g, "share")
        /\ ~BrowserRouteAnswers(p, g, "share")
        /\ ~NumberAnswers(p, g)

\* A proposal gives access once, and none once it was refused or is over.
ConfirmedOnce == unasked = {}

\* Nothing is confirmed of a grant that the person revoked, or that came to
\* its end.
OverProposesNothing == \A g \in Given : ConfirmAnswers(g) => g \notin over

\* A confirmation gives nothing the person may not give at that moment.
ConfirmWithinRights ==
    \A g \in Given : ConfirmAnswers(g) => "share" \in rights

\* A token never opens a prototype to anyone who has its address.
NeverMakesPublic ==
    \A p \in Parties, g \in Given :
        /\ ~Answers(p, g, "make-public")
        /\ ~BrowserRouteAnswers(p, g, "make-public")

\* Nothing but a token has /mcp answer.
TokenOnly == ~McpAnswersCookie

\* Not expected to hold: an agent that has used a refresh token is
\* answered only while the person has a session. The trace TLC breaks
\* it with is an agent that goes on working once the session is over.
IdleSignedOut ==
    \A g \in Given, a \in Actions :
        Answers("agent", g, a) /\ refresh[g][1] = "used" => session
=========================================================================
