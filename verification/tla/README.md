# TLA+ models

```sh
bun run formal
bunx tla verification/tla/Pipeline.tla.ts -noTE -workers 4
```

The first command checks every model, the second a single one. No Java is needed.
The pinned `tla` version is patched in `patches/`.

| Model             | Checks                                                                                |
| ----------------- | ------------------------------------------------------------------------------------- |
| `Registry.tla`    | No write is lost, refs never go backwards, and only allowed people write              |
| `Landing.tla`     | A change marked landed is merged, and clashing changes never both merge               |
| `Queue.tla`       | The merge queue never breaks the base and lands exactly what was tested               |
| `Pipeline.tla.ts` | A run, its jobs and its steps always agree; it calls the real code in `lifecycles.ts` |

If a model fails, fix the model or the code, not the invariant, unless the design
itself is wrong.

- `Fixed = FALSE` with `MaxPushes = 0` in `Landing.cfg`, and `Together = FALSE` in
  `Queue.cfg`, show the problems the current design avoids.
- The queue model assumes the base changes only through the queue. A direct push
  is not tested with the queued changes, so protect the branch if that matters.
