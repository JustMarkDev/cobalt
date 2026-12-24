--------------------------- MODULE Landing ---------------------------

EXTENDS Integers, FiniteSets

CONSTANTS
    Changes,
    Conflicting,
    Fixed,
    MaxPushes

VARIABLES
    state,
    checked,
    landings,
    merged,
    pending,
    failed,
    reopened,
    pushes

vars == <<state, checked, landings, merged, pending, failed, reopened, pushes>>

Clash(c, set) == \E d \in set : {c, d} \in Conflicting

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

Check(c) ==
    /\ state[c] = "open"
    /\ (~Fixed \/ pending = {})
    /\ ~Clash(c, merged)
    /\ External \notin merged
    /\ checked' = [checked EXCEPT ![c] = landings]
    /\ UNCHANGED <<state, landings, merged, pending, failed, reopened, pushes>>

Land(c) ==
    /\ state[c] = "open"
    /\ checked[c] >= 0
    /\ (~Fixed \/ checked[c] = landings)
    /\ state' = [state EXCEPT ![c] = "landed"]
    /\ landings' = landings + 1
    /\ pending' = pending \cup {c}
    /\ checked' = [checked EXCEPT ![c] = -1]
    /\ UNCHANGED <<merged, failed, reopened, pushes>>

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

ReopenOnlyAfterPush ==
    pushes = 0 => reopened = {}

NoTwoClashingMerged ==
    \A c, d \in merged : {c, d} \in Conflicting => c = d

=====================================================================
