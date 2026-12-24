# Effect in this app

Effect is for **server-side async code**. Components stay plain React, and
`convex/` has its own validators and transactions.

## The shape

```
errors.ts              tagged errors: NotFound, BackendUnavailable, InvalidInput, Refused
services/              one file per dependency (`forge.ts`: the API, as the signed-in person)
runtime.ts             wires every service's Live layer; `runServer` boundary
```

## Add a service

1. Create `services/thing.ts`. Copy `forge.ts`: a class-style
   `Context.Service`, a `ThingLive` layer, methods that return Effects.
2. Merge `ThingLive` into `AppLayer` in `runtime.ts` and add the key to
   `AppServices`.
3. Use it in a server function:

```ts
export const getThing = createServerFn({ method: 'GET' })
  .validator((d: { id: string }) => d)
  .handler(({ data }) =>
    runServer(
      Effect.gen(function* () {
        const id = yield* required(data, 'id')
        const thing = yield* Thing
        return yield* thing.load(id)
      }),
    ),
  )
```

`runServer` turns expected errors into what the router understands. Bugs throw
unchanged.

## Reading and writing the forge

A screen's data always comes from the public API, through the `Forge` service:

```ts
const forge = yield * Forge
const issues = yield * forge.call('issues.list', { owner, repo, state: 'open' })
```

It runs as the signed-in person, or as a visitor. A `404` is `NotFound`; a `403`,
`409`, `412` or `422` is `Refused`; anything else is `BackendUnavailable`. If no
operation gives what a screen needs, [add one](../../../../../packages/api/README.md).

## Rules

- Expected failures are tagged errors in the type (`Effect<A, NotFound>`).
  Handle them by name with `Effect.catchTag`. Do not `throw` for them.
- Wrap each outside call with `Effect.tryPromise` and map the error there, so
  nothing outside the service sees a raw `unknown`.
- Name effects with `Effect.fn('Service.method')` so traces and logs say where.
- Test a program by providing a different layer
  (`Effect.provide(Layer.succeed(Thing)(Thing.of({...})))`). See
  `effect.test.ts`.
- Do not import `effect` into route components or `convex/`.
