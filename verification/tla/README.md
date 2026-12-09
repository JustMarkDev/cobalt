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
