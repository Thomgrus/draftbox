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
    \* Deleting is given by a consent of its own, never by the one that
    \* gives the rest.
    StepUp,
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
    knows,      \* the codes (0) and refresh tokens (1 and up) a party has
    reading,    \* how many requests of each party to the token endpoint
                \* read the code of each grant, found it good, and have
                \* not used it up yet
    flight      \* the refresh token of a request to the token endpoint
                \* that was read and found good, and not yet used up

vars ==
    <<session, rights, grant, state, over, code, uses,
      took, refresh, first, split, access, tickets, knows, reading,
      flight>>

Parties == {"agent", "rogue"}
\* "use" stands for reading and publishing.
Scopes == {"use", "delete"}
Actions == Scopes \union {"share"}
Asked == {{"use"}, {"use", "delete"}}
\* "other" is any resource that is not /mcp.
Resources == {"mcp", "other"}
Grants == 1..MaxGrants
Gens == 1..MaxGen

NoGrant ==
    [by |-> "none", client |-> "none", scope |-> {}, aud |-> "none",
     approved |-> FALSE, signedIn |-> FALSE, stepped |-> FALSE]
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
    /\ knows = [p \in Parties |-> {}]
    /\ reading = [g \in Grants |-> [p \in Parties |-> 0]]
    /\ flight = [p \in Parties |-> Idle]

Free == {g \in Grants : state[g] = "none"}
Given == Grants \ Free

\* The grant, its code, its tokens and its tickets leave the database
\* together.
Wipe(gone) ==
    /\ state' = [g \in Grants |-> IF g \in gone THEN "gone" ELSE state[g]]
    /\ code' = [g \in Grants |-> IF g \in gone THEN "none" ELSE code[g]]
    /\ refresh' =
        [g \in Grants |->
            IF g \in gone THEN [n \in Gens |-> "none"] ELSE refresh[g]]
    /\ access' = {t \in access : t[1] \notin gone}
    /\ tickets' =
        IF TicketTied THEN {t \in tickets : t[1] \notin gone} ELSE tickets

SignIn ==
    /\ ~session
    /\ session' = TRUE
    /\ UNCHANGED
        <<rights, grant, state, over, code, uses, took, refresh, first,
          split, access, tickets, knows, reading, flight>>

\* The person signs out, or the session reaches its end.
SignOut ==
    /\ session
    /\ session' = FALSE
    /\ IF SessionEnds = "grants"
        THEN Wipe({g \in Grants : state[g] = "live"})
        ELSE UNCHANGED <<state, code, refresh, access, tickets>>
    /\ UNCHANGED
        <<rights, grant, over, uses, took, first, split, knows, reading,
          flight>>

\* The space is deleted, or the person is no longer among those who may
\* create: nothing is left of what they could do there.
Lose ==
    /\ rights # {}
    /\ rights' = {}
    /\ UNCHANGED
        <<session, grant, state, over, code, uses, took, refresh, first,
          split, access, tickets, knows, reading, flight>>

\* A request a party sends the browser of the person to the
\* authorization endpoint with. A client proves nothing of who it is: the
\* rogue names the client of the agent as well as its own, and has the
\* answer sent to itself, since that client takes its answers on the
\* machine it runs on, at any port.
Request(p, c, s, r) ==
    /\ c = "agent" => r = "mcp"
    /\ p = "agent" => c = "agent"
    /\ c = "rogue" => s = {"use"}

\* The authorization server keeps a session of its own from the first
\* approval on, which outlives the one of the application.
SignedIn == IF CheckSession THEN session ELSE session \/ Given # {}

\* The authorization server stores a grant and sends its code to the
\* party that began the request.
Issue(p, c, s, r, approved, stepped) ==
    /\ Free # {}
    /\ LET g == CHOOSE f \in Free : \A h \in Free : f <= h IN
        /\ grant' =
            [grant EXCEPT ![g] =
                [by |-> p, client |-> c, scope |-> s, aud |-> r,
                 approved |-> approved, signedIn |-> session,
                 stepped |-> stepped]]
        /\ state' = [state EXCEPT ![g] = "live"]
        /\ code' = [code EXCEPT ![g] = "fresh"]
        /\ knows' = [knows EXCEPT ![p] = @ \union {<<g, 0>>}]
    /\ UNCHANGED
        <<session, rights, over, uses, took, refresh, first, split,
          access, tickets, reading, flight>>

\* Whoever is at the browser approves a request. The person approves
\* what they began with their agent, and a client that shows its own
\* name. The consent that gives deleting is another gesture than the
\* one that gives the rest.
Approve(p, c, s, r, gesture) ==
    /\ Request(p, c, s, r)
    /\ SignedIn
    /\ p = "agent" \/ c = "rogue"
    /\ gesture = "delete" => "delete" \in s
    /\ LET wanted ==
            IF StepUp /\ gesture = "plain" THEN s \ {"delete"} ELSE s
       IN Issue(
            p, c,
            IF RightsAtCall THEN wanted ELSE wanted \intersect rights,
            r, TRUE, gesture = "delete")

\* The authorization server answers by itself a request that a grant it
\* has for the same client already covers. The person agreed to it only
\* if they gave that grant to the party that now asks.
Remembered(p, c, s, r) ==
    LET covering ==
            {g \in Grants :
                /\ state[g] = "live"
                /\ grant[g].client = c
                /\ grant[g].aud = r
                /\ s \subseteq grant[g].scope}
    IN
    /\ ~AskEachTime
    /\ Request(p, c, s, r)
    /\ SignedIn
    /\ covering # {}
    /\ Issue(
        p, c, s, r,
        \E g \in covering : grant[g].by = p /\ grant[g].approved,
        FALSE)

\* The person removes an agent from those they connected.
Revoke(g) ==
    /\ state[g] = "live"
    /\ over' = over \union {g}
    /\ CASE Revokes = "all" -> Wipe({g})
         [] Revokes = "grant" ->
            /\ state' = [state EXCEPT ![g] = "gone"]
            /\ UNCHANGED <<code, refresh, access, tickets>>
         [] Revokes = "access" ->
            /\ access' = {t \in access : t[1] # g}
            /\ UNCHANGED <<state, code, refresh, tickets>>
    /\ UNCHANGED
        <<session, rights, grant, uses, took, first, split, knows,
          reading, flight>>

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
    /\ UNCHANGED
        <<session, rights, grant, uses, took, first, split, knows,
          reading, flight>>

\* The rogue reads a code on its way to the agent, or a refresh token
\* where the agent keeps it, once.
Leak(g, n) ==
    /\ Theft
    /\ <<g, n>> \in knows["agent"] \ knows["rogue"]
    /\ \A t \in knows["rogue"] : grant[t[1]].by = "rogue"
    /\ knows' = [knows EXCEPT !["rogue"] = @ \union {<<g, n>>}]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, reading, flight>>

\* The rogue has the agent take a code that answers a request of the
\* rogue.
Plant(g) ==
    /\ Theft
    /\ <<g, 0>> \in knows["rogue"] \ knows["agent"]
    /\ knows' = [knows EXCEPT !["agent"] = @ \union {<<g, 0>>}]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took,
          refresh, first, split, access, tickets, reading, flight>>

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
          /\ UNCHANGED <<state, code, refresh, access, tickets>>
       \/ /\ code[g] = "used"
          /\ CodeOnce
          /\ Wipe({g})
          /\ UNCHANGED reading
    /\ UNCHANGED
        <<session, rights, grant, over, uses, took, first, split, knows,
          flight>>

\* The token endpoint uses the code up and stores the tokens.
FinishCode(p, g) ==
    /\ reading[g][p] > 0
    /\ reading' = [reading EXCEPT ![g][p] = @ - 1]
    /\ IF Revokes = "all" /\ state[g] # "live"
        THEN UNCHANGED
            <<state, code, refresh, access, tickets, uses, took, knows>>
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
            /\ UNCHANGED <<state, tickets>>
    /\ UNCHANGED <<session, rights, grant, over, first, split, flight>>

\* The token endpoint reads the refresh token a party sends.
PresentRefresh(p, g, n) ==
    /\ flight[p] = Idle
    /\ <<g, n>> \in knows[p]
    /\ state[g] = "live"
    /\ \/ /\ refresh[g][n] = "live"
          /\ flight' = [flight EXCEPT ![p] = <<g, n>>]
          /\ UNCHANGED <<state, code, refresh, access, tickets, first, split>>
       \/ /\ refresh[g][n] = "used"
          /\ Refresh = "detect"
          /\ Wipe({g})
          /\ Presented(p, g, n)
          /\ UNCHANGED flight
       \/ /\ refresh[g][n] = "none" \/ Refresh # "detect"
          /\ refresh[g][n] # "live"
          /\ Presented(p, g, n)
          /\ UNCHANGED <<state, code, refresh, access, tickets, flight>>
    /\ UNCHANGED
        <<session, rights, grant, over, uses, took, knows, reading>>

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
            <<state, code, refresh, access, tickets, knows, first, split>>
        ELSE
            /\ Presented(p, g, n)
            /\ IF ConsumeOnce /\ Refresh # "keep" /\ refresh[g][n] # "live"
                THEN
                    /\ IF Refresh = "detect"
                        THEN Wipe({g})
                        ELSE UNCHANGED
                            <<state, code, refresh, access, tickets>>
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
                    /\ UNCHANGED <<state, code, tickets>>
    /\ UNCHANGED <<session, rights, grant, over, uses, took, reading>>

\* The database forgets a refresh token that was used.
Forget(g, n) ==
    /\ ~KeepUsed
    /\ refresh[g][n] = "used"
    /\ refresh' = [refresh EXCEPT ![g][n] = "none"]
    /\ UNCHANGED
        <<session, rights, grant, state, over, code, uses, took, first,
          split, access, tickets, knows, reading, flight>>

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
          refresh, first, split, access, knows, reading, flight>>

Next ==
    \/ SignIn
    \/ SignOut
    \/ Lose
    \/ \E p \in Parties, c \in Parties, s \in Asked, r \in Resources :
        \/ \E gesture \in {"plain", "delete"} : Approve(p, c, s, r, gesture)
        \/ Remembered(p, c, s, r)
    \/ \E p \in Parties :
        \/ FinishRefresh(p)
        \/ \E g \in Grants :
            \/ PresentCode(p, g)
            \/ FinishCode(p, g)
            \/ Ticket(p, g)
            \/ \E n \in Gens : PresentRefresh(p, g, n)
    \/ \E g \in Grants :
        \/ Revoke(g)
        \/ End(g)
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
             aud : Resources, approved : BOOLEAN, signedIn : BOOLEAN,
             stepped : BOOLEAN]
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

\* /mcp would answer a page of the rogue open in the browser of the
\* person, were it to take the cookie that comes with the request.
McpAnswersCookie == ~McpBearerOnly /\ session /\ rights # {}

\* A grant goes to a party the person approved a request of.
Approved == \A g \in Given : grant[g].approved

\* No grant is made on a browser the person no longer has a session in.
MadeSignedIn == \A g \in Given : grant[g].signedIn

\* Deleting is given by its own consent only.
DeleteSteppedUp ==
    \A g \in Given : "delete" \in grant[g].scope => grant[g].stepped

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

\* A token never gives access to someone else.
NeverShares ==
    \A p \in Parties, g \in Given :
        ~Answers(p, g, "share") /\ ~BrowserRouteAnswers(p, g, "share")

\* Nothing but a token has /mcp answer.
TokenOnly == ~McpAnswersCookie

\* Not expected to hold: an agent that has used a refresh token is
\* answered only while the person has a session. The trace TLC breaks
\* it with is an agent that goes on working once the session is over.
IdleSignedOut ==
    \A g \in Given, a \in Actions :
        Answers("agent", g, a) /\ refresh[g][1] = "used" => session
=========================================================================
