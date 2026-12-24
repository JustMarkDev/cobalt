-------------------------- MODULE Registry --------------------------

EXTENDS Naturals, FiniteSets

CONSTANTS
    Branches,
    Actors,
    Writable,
    MaxVersion,
    MaxWrites,
    MaxMerges

ASSUME Branches # {}
ASSUME Writable \subseteq Actors
ASSUME MaxVersion \in Nat /\ MaxWrites \in Nat /\ MaxMerges \in Nat

VARIABLES
    refs,
    nextId,
    writes,
    merges,
    readBranch,
    readVersion

vars == <<refs, nextId, writes, merges, readBranch, readVersion>>

Init ==
    /\ refs = [b \in Branches |->
                 [version |-> 0, ids |-> {}]]
    /\ nextId = 1
    /\ writes = {}
    /\ merges = {}
    /\ readBranch = [a \in Actors |-> CHOOSE b \in Branches : TRUE]
    /\ readVersion = [a \in Actors |-> 0]

Read(a, b) ==
    /\ a \in Actors
    /\ b \in Branches
    /\ readBranch' = [readBranch EXCEPT ![a] = b]
    /\ readVersion' = [readVersion EXCEPT ![a] = refs[b].version]
    /\ UNCHANGED <<refs, nextId, writes, merges>>

Write(a, b) ==
    /\ a \in Writable
    /\ b \in Branches
    /\ nextId <= MaxWrites
    /\ refs[b].version < MaxVersion
    /\ readBranch[a] = b
    /\ readVersion[a] = refs[b].version
    /\ LET v == refs[b].version
           id == nextId
       IN /\ refs' = [refs EXCEPT ![b] =
                [version |-> v + 1,
                 ids |-> refs[b].ids \cup {id}]]
          /\ nextId' = id + 1
          /\ writes' = writes \cup
               {[id |-> id, actor |-> a, branch |-> b,
                 base |-> v, result |-> v + 1]}
          /\ UNCHANGED <<merges, readBranch, readVersion>>

Merge(a, from, into) ==
    /\ a \in Writable
    /\ from \in Branches
    /\ into \in Branches
    /\ from # into
    /\ Cardinality(merges) < MaxMerges
    /\ readBranch[a] = from
    /\ readVersion[a] = refs[from].version
    /\ LET fv == refs[from].version
           tv == refs[into].version
           nv == IF fv > tv THEN fv + 1 ELSE tv + 1
       IN /\ nv <= MaxVersion
          /\ refs' = [refs EXCEPT ![into] =
               [version |-> nv,
                ids |-> refs[from].ids \cup refs[into].ids]]
          /\ merges' = merges \cup
               {[actor |-> a, from |-> from, into |-> into,
                 fromVersion |-> fv, intoVersion |-> tv, result |-> nv]}
          /\ UNCHANGED <<nextId, writes, readBranch, readVersion>>

Next ==
    \/ \E a \in Actors, b \in Branches : Read(a, b)
    \/ \E a \in Writable, b \in Branches : Write(a, b)
    \/ \E a \in Writable, from \in Branches, into \in Branches :
         Merge(a, from, into)

Spec == Init /\ [][Next]_vars

TypeInvariant ==
    /\ refs \in [Branches -> [version: Nat, ids: SUBSET Nat]]
    /\ nextId \in Nat
    /\ writes \subseteq
         [id: Nat, actor: Actors, branch: Branches, base: Nat, result: Nat]
    /\ merges \subseteq
         [actor: Actors, from: Branches, into: Branches,
          fromVersion: Nat, intoVersion: Nat, result: Nat]
    /\ readBranch \in [Actors -> Branches]
    /\ readVersion \in [Actors -> Nat]

NoLostUpdate ==
    \A w \in writes :
        /\ refs[w.branch].version >= w.result
        /\ w.id \in refs[w.branch].ids

RefMonotonic ==
    /\ \A w \in writes :
        /\ w.result = w.base + 1
        /\ w.base < w.result
        /\ w.result <= refs[w.branch].version
    /\ \A m \in merges :
        /\ m.fromVersion < m.result
        /\ m.intoVersion < m.result
        /\ m.fromVersion <= refs[m.from].version
        /\ m.intoVersion <= refs[m.into].version
        /\ m.result <= refs[m.into].version

NoUnauthorizedWrite ==
    /\ \A w \in writes : w.actor \in Writable
    /\ \A m \in merges : m.actor \in Writable

ReadsNeverAhead ==
    \A a \in Actors : readVersion[a] <= refs[readBranch[a]].version

====================================================================
