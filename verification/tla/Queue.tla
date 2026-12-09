---------------------------- MODULE Queue ----------------------------
\* The merge queue, as cobalt runs it with "Test queued changes together".
\*
\* What a branch holds is modelled as the set of changes in it. CI is a
\* function of that content: it fails when the content holds all of one of
\* the Bad sets (two changes that each pass alone and break together).
\*
\* Together = FALSE is the queue before speculation: a change is tested on
\* its own branch, made from the base as it was when the change was opened
\* (here: the empty base). Together = TRUE is the queue with speculation:
\* the first Depth changes are each merged with the base and every change
\* ahead of them, CI runs on that, and a change lands only when its merged
\* commit passed. A change that lands is merged into git afterwards; until
\* then the queue chains on its merged commit, and no other change lands
\* while its merge is pending (the landing fix in Landing.tla).
\*
\* The base only changes through the queue: no pushes straight to it.
\*
\* NoBrokenBase: the base never holds a combination that fails.
\* LandedAsTested: the merge puts into the base exactly the content the
\* change's checks passed on.

EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    Changes,   \* e.g. {"a", "b", "c"}
    Bad,       \* sets of changes that fail together, e.g. {{"a", "b"}}
    Depth,     \* how many changes are merged ahead of time
    Together   \* TRUE: speculation on; FALSE: each change tested alone

VARIABLES
    queue,     \* the changes waiting, in order
    base,      \* the changes merged into the base
    pending,   \* the change marked landed whose merge has not run, or {}
    pendingAt, \* the content of its merged commit
    spec,      \* the merged commits: a sequence of [c, content]
    landed,    \* the changes that landed
    left,      \* the changes taken out of the queue
    with       \* Change -> the content it landed with (or {})

vars == <<queue, base, pending, pendingAt, spec, landed, left, with>>

Fails(s) == \E b \in Bad : b \subseteq s

Range(s) == {s[i] : i \in 1..Len(s)}

Min(a, b) == IF a < b THEN a ELSE b

Init ==
    /\ queue = <<>>
    /\ base = {}
    /\ pending = {}
    /\ pendingAt = {}
    /\ spec = <<>>
    /\ landed = {}
    /\ left = {}
    /\ with = [c \in Changes |-> {}]

Enqueue(c) ==
    /\ c \notin Range(queue) \cup landed \cup left
    /\ queue' = Append(queue, c)
    /\ UNCHANGED <<base, pending, pendingAt, spec, landed, left, with>>

\* Rebuild the merged commits: on the landed commit while its merge is
\* pending, else on the base, each one on top of the one before.
Start == IF pending # {} THEN pendingAt ELSE base

Speculate ==
    /\ Together
    /\ spec' = [i \in 1..Min(Len(queue), Depth) |->
                  [c |-> queue[i],
                   content |-> Start \cup {queue[j] : j \in 1..i}]]
    /\ UNCHANGED <<queue, base, pending, pendingAt, landed, left, with>>

\* What CI ran on for the change first in the queue.
Tested(c) ==
    IF Together
    THEN IF Len(spec) > 0 /\ spec[1].c = c THEN spec[1].content ELSE {}
    ELSE {c}

Remove(s, c) == SelectSeq(s, LAMBDA x : x # c)

\* The first lands when what it was tested on passed. No other landing
\* while a merge is pending.
Land ==
    /\ Len(queue) > 0
    /\ pending = {}
    /\ LET c == Head(queue) IN
        /\ Tested(c) # {}
        /\ ~Fails(Tested(c))
        /\ queue' = Tail(queue)
        /\ landed' = landed \cup {c}
        /\ pending' = {c}
        /\ pendingAt' = IF Together THEN Tested(c) ELSE base \cup {c}
        /\ with' = [with EXCEPT ![c] = Tested(c)]
        /\ spec' = IF Together /\ Len(spec) > 0 THEN Tail(spec) ELSE spec
    /\ UNCHANGED <<base, left>>

\* The merge into git, some time after the land.
Merge ==
    /\ pending # {}
    /\ base' = base \cup pending
    /\ pending' = {}
    /\ pendingAt' = {}
    /\ UNCHANGED <<queue, spec, landed, left, with>>

\* The first fails: it leaves the queue.
FrontFails ==
    /\ Len(queue) > 0
    /\ LET c == Head(queue) IN
        /\ Tested(c) # {}
        /\ Fails(Tested(c))
        /\ queue' = Tail(queue)
        /\ left' = left \cup {c}
    /\ spec' = <<>>
    /\ UNCHANGED <<base, pending, pendingAt, landed, with>>

\* A later one fails while everything ahead of it passed: it leaves at once.
LaterFails ==
    /\ Together
    /\ \E k \in 2..Len(spec) :
        /\ k <= Len(queue)
        /\ \A j \in 1..k : spec[j].c = queue[j]
        /\ \A j \in 1..(k - 1) : ~Fails(spec[j].content)
        /\ Fails(spec[k].content)
        /\ queue' = Remove(queue, spec[k].c)
        /\ left' = left \cup {spec[k].c}
    /\ spec' = <<>>
    /\ UNCHANGED <<base, pending, pendingAt, landed, with>>

\* Someone takes a change out by hand.
Leave(c) ==
    /\ c \in Range(queue)
    /\ queue' = Remove(queue, c)
    /\ left' = left \cup {c}
    /\ spec' = <<>>
    /\ UNCHANGED <<base, pending, pendingAt, landed, with>>

Next ==
    \/ \E c \in Changes : Enqueue(c) \/ Leave(c)
    \/ Speculate
    \/ Land
    \/ Merge
    \/ FrontFails
    \/ LaterFails

Spec == Init /\ [][Next]_vars

TypeInvariant ==
    /\ base \subseteq Changes
    /\ landed \subseteq Changes
    /\ left \subseteq Changes
    /\ Range(queue) \subseteq Changes

NoBrokenBase == ~Fails(base) /\ (pending = {} \/ ~Fails(pendingAt))

LandedAsTested ==
    /\ pending # {} => pendingAt = base \cup pending
    /\ \A c \in landed : Together => ~Fails(with[c])
=============================================================================
