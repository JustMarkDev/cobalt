# Bend reference model

`main.bend` is a pure reference model of the permission and ref-validation
step for a registry write. `LAWS.bend` states the specification; `PROOF.bend`
proves every law by case analysis over the closed `Role` and `Ref` sums.

Bend does not run on Windows, so these files are checked on Linux/macOS or in
CI, not on a developer's Windows machine.

## Check

From this directory:

```sh
bend PROOF.bend
# ALL PROOFS CHECK
```

`bend LAWS.bend --check-only` is expected to fail with open claims: that is the
specification without its proofs.

## Verify with the kernel

`--verdict` rechecks the same book with the proven BendTT kernel instead of
only the everyday checker:

```sh
bend PROOF.bend --verdict
# ALL PROOFS CHECK
```

Exit status is 0 only when every proof checks. If Bend reports `SOME PROOFS
FAIL`, the model or the proofs changed and the gate must not be waived. On a
release where `--verdict` reports a checker/kernel translation mismatch, keep
the ordinary `bend PROOF.bend` result separate from the kernel result and
record both.

To inspect the translation the kernel reads:

```sh
bend PROOF.bend -o PROOF.bendtt
```
