# Registry TLA+ model

`Registry.tla` models a small registry of versioned refs:

- `Read(actor, branch)` records a snapshot.
- `Write(actor, branch)` applies only if the actor's snapshot is the
  current version, so a stale writer must read again.
- `Merge(actor, from, into)` requires a fresh `from` snapshot, unions the two
  ref histories, and moves `into` strictly past both parents.

The model is deliberately bounded (`MaxVersion`, `MaxWrites`) so TLC checks
every reachable state. The invariants are:

| Invariant             | What it rules out                                      |
| --------------------- | ------------------------------------------------------ |
| `NoLostUpdate`        | an accepted write disappearing from its ref's history  |
| `RefMonotonic`        | a ref version going backwards or a merge not advancing |
| `NoUnauthorizedWrite` | an actor outside `Writable` appearing in the audit log |
| `ReadsNeverAhead`     | a snapshot ahead of the ref it came from               |
| `TypeInvariant`       | malformed state records                                |

## Run TLC

The portable JDK and TLC jar on this machine are:

- `%USERPROFILE%\.tools\jdk\jdk-21.0.13.1+2\bin\java.exe`
- `%USERPROFILE%\.tools\tla\tla2tools.jar`

TLC resolves a module by name, so run it from this directory. Exact command
(PowerShell, from the repository root):

```powershell
Push-Location verification\tla
& "$env:USERPROFILE\.tools\jdk\jdk-21.0.13.1+2\bin\java.exe" `
  -XX:+UseParallelGC `
  -cp "$env:USERPROFILE\.tools\tla\tla2tools.jar" `
  tlc2.TLC -workers 4 -config Registry.cfg Registry.tla
Pop-Location
```

Expected ending:

```text
Model checking completed. No error has been found.
```

A failure prints the invariant name and a counterexample trace. Fix the
model, not the invariant, unless the design itself is wrong.

# Landing TLA+ model

`Landing.tla` models how a change lands: the "merges without conflicts"
check runs before the landing mutation, the mutation marks the change landed,
and the merge into git runs afterwards. Its invariants:

| Invariant             | What it rules out                                               |
| --------------------- | --------------------------------------------------------------- |
| `LandedMeansMerged`   | a change marked landed whose merge failed for good              |
| `ReopenOnlyAfterPush` | a landing through cobalt sent back because another one raced it |
| `NoTwoClashingMerged` | two changes that edit the same lines both merged                |
| `TypeInvariant`       | malformed state records                                         |

`Fixed = FALSE` is the code before the fix. TLC finds a trace in six steps:
check B, land B, check A against a base that does not have B yet (its merge
has not run), land A, merge A, merge B fails while B says it landed.
`Fixed = TRUE` is the code now: no check runs while a landing on the base
waits for its merge, the landing is refused when anything landed on the base
since its check, and a merge that conflicts (a push straight to the base can
still race) reopens the change with the reason.

Run it the same way (`-config Landing.cfg Landing.tla`). On macOS or Linux,
with any JDK 11 or later:

```sh
cd verification/tla
java -XX:+UseParallelGC -cp /path/to/tla2tools.jar tlc2.TLC -workers 4 \
  -config Landing.cfg Landing.tla
```

Set `Fixed = FALSE` and `MaxPushes = 0` in `Landing.cfg` to see the old
counterexample.

# Queue TLA+ model

`Queue.tla` models the merge queue with **Test queued changes together**. A
branch's content is the set of changes in it, and CI fails when the content
holds all of one of the `Bad` sets: changes that pass alone and break
together. Its invariants:

| Invariant        | What it rules out                                                        |
| ---------------- | ------------------------------------------------------------------------ |
| `NoBrokenBase`   | the base holding a combination that fails                                |
| `LandedAsTested` | a merge putting into the base anything other than what its checks ran on |
| `TypeInvariant`  | malformed state records                                                  |

`Together = TRUE` is the queue now: each of the first `Depth` changes is
merged with the base and everything ahead of it, a change lands only when
that merged commit passed, a later one that fails while everything ahead
passed leaves at once, and while a landed change waits for its merge the
queue builds on its merged commit. `Together = FALSE` is each change tested
on its own: TLC finds two changes that pass alone and break the base once
both land.

The model assumes the base changes only through the queue. A push straight
to the base between a test and a land is not tested with the change; protect
the branch if that matters.

```sh
java -XX:+UseParallelGC -cp /path/to/tla2tools.jar tlc2.TLC -workers 4 \
  -config Queue.cfg Queue.tla
```

Changing `Start` to always use the base (building on the base while a
landed change's merge is still pending) breaks `LandedAsTested`.
