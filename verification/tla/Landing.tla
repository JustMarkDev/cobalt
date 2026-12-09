--------------------------- MODULE Landing ---------------------------
\* Landing a change, as cobalt does it.
\*
\* A change is checked against its base outside the landing mutation (does
\* it merge without conflicts?), then the mutation marks it landed, and the
\* merge into git happens afterwards. Two changes that edit the same lines
\* can both be checked against the same base, and both marked landed: the
\* second merge then fails for good while the change says it landed.
\*
\* Fixed = FALSE is the code before the fix. Fixed = TRUE adds what the fix
\* does: no check runs while a landing on the base waits for its merge, the
\* check records how many landings its base had seen and the mutation
\* refuses when that moved, and a merge that conflicts (a push straight to
\* the base can still race) sends the change back to open.
\*
\* LandedMeansMerged: a change that says it landed is merged, or its merge
\* is still to run. A failed merge never leaves a change marked landed.

EXTENDS Integers, FiniteSets

CONSTANTS
    Changes,      \* the changes, e.g. {"a", "b"}
    Conflicting,  \* pairs that edit the same lines, as sets {x, y}
    Fixed,        \* TRUE models the fix, FALSE the code before it
    MaxPushes     \* how many pushes straight to the base TLC explores

VARIABLES
    state,        \* Change -> "open" | "landed"
    checked,      \* Change -> the base landings seen when checked, or -1
    landings,     \* how many landings the base has recorded
    merged,       \* the changes whose code is in the base
    pending,      \* the changes marked landed whose merge has not run
    failed,       \* the changes whose merge failed while marked landed
    reopened,     \* the changes sent back to open after their merge failed
    pushes        \* how many pushes went straight to the base

vars == <<state, checked, landings, merged, pending, failed, reopened, pushes>>

Clash(c, set) == \E d \in set : {c, d} \in Conflicting

\* A push straight to the base brings code that clashes with every change.
External == "external"

Init ==
    /\ state = [c \in Changes |-> "open"]
    /\ checked = [c \in Changes |-> -1]
    /\ landings = 0
    /\ merged = {}
    /\ pending = {}
    /\ failed = {}
    /\ reopened = {}
    /\ pushes = 0

\* The git stops, read before the mutation: the change merges into the base
\* as it is now.
Check(c) ==
    /\ state[c] = "open"
    /\ (~Fixed \/ pending = {})
    /\ ~Clash(c, merged)
    /\ External \notin merged
    /\ checked' = [checked EXCEPT ![c] = landings]
    /\ UNCHANGED <<state, landings, merged, pending, failed, reopened, pushes>>

\* The landing mutation. Before the fix it trusts any earlier check; with
\* it, the check must have seen every landing on the base.
Land(c) ==
    /\ state[c] = "open"
    /\ checked[c] >= 0
    /\ (~Fixed \/ checked[c] = landings)
    /\ state' = [state EXCEPT ![c] = "landed"]
    /\ landings' = landings + 1
    /\ pending' = pending \cup {c}
    /\ checked' = [checked EXCEPT ![c] = -1]
    /\ UNCHANGED <<merged, failed, reopened, pushes>>

\* The merge into git, after the mutation.
Merge(c) ==
    /\ c \in pending
    /\ pending' = pending \ {c}
    /\ IF ~Clash(c, merged) /\ External \notin merged
       THEN /\ merged' = merged \cup {c}
            /\ UNCHANGED <<state, failed, reopened>>
       ELSE IF Fixed
            THEN /\ state' = [state EXCEPT ![c] = "open"]
                 /\ reopened' = reopened \cup {c}
                 /\ UNCHANGED <<merged, failed>>
            ELSE /\ failed' = failed \cup {c}
                 /\ UNCHANGED <<state, merged, reopened>>
    /\ UNCHANGED <<checked, landings, pushes>>

\* Someone pushes straight to the base, past cobalt.
Push ==
    /\ pushes < MaxPushes
    /\ pushes' = 1
    /\ merged' = merged \cup {External}
    /\ UNCHANGED <<state, checked, landings, pending, failed, reopened>>

Next ==
    \/ \E c \in Changes : Check(c) \/ Land(c) \/ Merge(c)
    \/ Push

Spec == Init /\ [][Next]_vars

TypeInvariant ==
    /\ state \in [Changes -> {"open", "landed"}]
    /\ pending \subseteq Changes
    /\ failed \subseteq Changes

LandedMeansMerged ==
    \A c \in Changes :
        state[c] = "landed" => (c \in merged \/ c \in pending)

\* Only a push past cobalt can send a landed change back: landings through
\* cobalt never race each other.
ReopenOnlyAfterPush ==
    pushes = 0 => reopened = {}

NoTwoClashingMerged ==
    \A c, d \in merged : {c, d} \in Conflicting => c = d

=====================================================================
