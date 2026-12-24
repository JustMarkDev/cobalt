# Bend reference model

`main.bend` models permission and ref checks for a registry write. `LAWS.bend`
states the rules and `PROOF.bend` proves them. Bend runs on Linux and macOS only.

```sh
bend PROOF.bend
bend PROOF.bend --verdict   # recheck with the proven kernel
```

Both must print `ALL PROOFS CHECK`. If one reports `SOME PROOFS FAIL`, don't waive
it. If `--verdict` reports a translation mismatch, record the two results
separately. `bend LAWS.bend --check-only` is expected to fail.
