---------------------------- MODULE Queue ----------------------------

EXTENDS Integers, Sequences, FiniteSets

CONSTANTS
    Changes,
    Bad,
    Depth,
    Together

VARIABLES
    queue,
    base,
    pending,
    pendingAt,
    spec,
    landed,
    left,
    with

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

Start == IF pending # {} THEN pendingAt ELSE base

Speculate ==
    /\ Together
    /\ spec' = [i \in 1..Min(Len(queue), Depth) |->
                  [c |-> queue[i],
                   content |-> Start \cup {queue[j] : j \in 1..i}]]
    /\ UNCHANGED <<queue, base, pending, pendingAt, landed, left, with>>

Tested(c) ==
    IF Together
    THEN IF Len(spec) > 0 /\ spec[1].c = c THEN spec[1].content ELSE {}
    ELSE {c}

Remove(s, c) == SelectSeq(s, LAMBDA x : x # c)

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

Merge ==
    /\ pending # {}
    /\ base' = base \cup pending
    /\ pending' = {}
    /\ pendingAt' = {}
    /\ UNCHANGED <<queue, spec, landed, left, with>>

FrontFails ==
    /\ Len(queue) > 0
    /\ LET c == Head(queue) IN
        /\ Tested(c) # {}
        /\ Fails(Tested(c))
        /\ queue' = Tail(queue)
        /\ left' = left \cup {c}
    /\ spec' = <<>>
    /\ UNCHANGED <<base, pending, pendingAt, landed, with>>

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
