-------------------------- MODULE Registry --------------------------
\* A small model of the registry's ref updates and merges.
\*
\* Refs are versioned. A writer must first read the ref and then write
\* against exactly that version; a stale writer is refused and has to
\* read again. A merge joins the contribution sets of two refs and moves
\* the target strictly past both parent versions. Ref histories only grow.
\*
\* The three properties the implementation must keep are:
\*   NoLostUpdate        every accepted write stays in its ref's history
\*   RefMonotonic        versions never go backwards and merges advance
\*   NoUnauthorizedWrite only writable actors appear in writes and merges
\*
\* The model is bounded by MaxVersion and MaxWrites so TLC can check it
\* exhaustively. The bounds are part of the model, not of the design.

EXTENDS Naturals, FiniteSets

CONSTANTS
    Branches,      \* the refs in the registry, e.g. {"main", "feature"}
    Actors,        \* every identity that can read
    Writable,      \* the identities allowed to write or merge
    MaxVersion,    \* bound: the largest ref version TLC explores
    MaxWrites,     \* bound: the largest write id TLC explores
    MaxMerges      \* bound: how many merge records TLC explores

ASSUME Branches # {}
ASSUME Writable \subseteq Actors
ASSUME MaxVersion \in Nat /\ MaxWrites \in Nat /\ MaxMerges \in Nat

VARIABLES
    refs,          \* Branch -> [version: Nat, ids: SUBSET Nat]
    nextId,        \* the next contribution id
    writes,        \* accepted writes, as records
    merges,        \* accepted merges, as records
    readBranch,    \* Actor -> the branch that actor last read
    readVersion    \* Actor -> the version that actor last read

vars == <<refs, nextId, writes, merges, readBranch, readVersion>>

\* Every actor starts on the first branch at version 0. Only a Read
\* changes a snapshot, so a writer that has not re-read is stale.
Init ==
    /\ refs = [b \in Branches |->
                 [version |-> 0, ids |-> {}]]
    /\ nextId = 1
    /\ writes = {}
    /\ merges = {}
    /\ readBranch = [a \in Actors |-> CHOOSE b \in Branches : TRUE]
    /\ readVersion = [a \in Actors |-> 0]

\* A read is always allowed. It is what makes a later write fresh.
Read(a, b) ==
    /\ a \in Actors
    /\ b \in Branches
    /\ readBranch' = [readBranch EXCEPT ![a] = b]
    /\ readVersion' = [readVersion EXCEPT ![a] = refs[b].version]
    /\ UNCHANGED <<refs, nextId, writes, merges>>

\* An optimistic write. It only applies when the actor's last read is
\* still the current version, so two writers that read the same version
\* cannot both advance the ref without one of them re-reading first.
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

\* Merge the source into the target. The source snapshot must be fresh.
\* The target is read at the moment of the merge, and the result unions
\* both histories, so no contribution is dropped. The new version is
\* strictly above both parents.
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

\* No accepted write is ever dropped from the ref it wrote. A merge
\* copies the source ids into the target, and no action removes ids.
NoLostUpdate ==
    \A w \in writes :
        /\ refs[w.branch].version >= w.result
        /\ w.id \in refs[w.branch].ids

\* Ref versions only grow. A write moves one step; a merge moves beyond
\* both parents. Records keep the parent versions that were observed.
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

\* Only identities in Writable appear in the audit records.
NoUnauthorizedWrite ==
    /\ \A w \in writes : w.actor \in Writable
    /\ \A m \in merges : m.actor \in Writable

\* A snapshot may lag the ref, but it can never run ahead of it.
ReadsNeverAhead ==
    \A a \in Actors : readVersion[a] <= refs[readBranch[a]].version

====================================================================
