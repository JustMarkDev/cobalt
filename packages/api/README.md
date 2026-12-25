# The HTTP API

This file is for changing the code. The public contract is in
`apps/web/content/docs/api/`.

## The shape

| File                                      | What it holds                                        |
| ----------------------------------------- | ---------------------------------------------------- |
| `registry.ts`, `pipeline.ts`              | `defineOp`, the router and what all operations share |
| `ops/*.ts`                                | The operations, one file per area                    |
| `schemas.ts`, `bodies.ts`                 | Public objects and write bodies                      |
| `problem.ts`                              | The error catalog                                    |
| `domain/`                                 | The data; `port.ts` is the interface                 |
| `lifecycles.ts`                           | Every state and the moves between them               |
| `auth.ts`, `limiter.ts`, `idempotency.ts` | Tokens and scopes, rate limits, idempotency          |
| `convex-api.ts`, `boot.ts`                | The API on Convex, and its start with retries        |
| `openapi.ts`, `docs.ts`                   | What is generated from the operations                |
| `screens.ts`                              | Operations a page calls directly on Convex           |
| `sample*.ts`, `testing.ts`                | Sample data and the test harness                     |

There are two stores: `ConvexDomain` for the app, and `MemoryDomain` for the CLI,
docs examples and fast tests. Logic that does not touch storage goes in a shared
module, so both give the same answers. `bun run test:convex` runs the suite on
Convex.

## Add an operation

1. Add new objects to `schemas.ts` with `obj(...)` and `named('Name', ...)`.
2. Write `defineOp({...})` in `ops/<area>.ts` and add it to that file's list.
   `safety`, `scopes` and the other flags are published, so they must be true.
3. Add an `async` method to `DomainPort` and implement it in both stores. A write
   bumps the object's `version` and emits **one event** carrying the object.
4. If it is read often, add a `version` probe. The version must cover
   **everything in the representation**, derived values included.
5. Add the path to `SHAPE_PATHS` in `api.test.ts` and a case for each error.
6. If a page uses it and it needs only Convex, add it to `screens.ts` and
   `screens.test.ts`. Put a write's body schema in `bodies.ts` and check it in
   Convex with `bodyOf`.
7. Run these and commit what they change:

```sh
bun scripts/api-snapshot.ts
bun scripts/api-docs.ts
bun scripts/api-sdk.ts
bun test packages/api
```

## Rules that are tested

- v1 only adds: never remove, rename or retype a field, or make an optional
  parameter required.
- Every error code is in `errorCatalog` and on the errors page. Clients branch on
  `code`, never on `detail`.
- Every response matches its schema exactly.
- An unknown query parameter is a `400`. A private thing is a `404`.
- A cached body is keyed by version **and** what the caller can do.
- A flood of denied requests must not become a flood of store writes.
- A state changes only by a move in `lifecycles.ts`, in the same transaction.
