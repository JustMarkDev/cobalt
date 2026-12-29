<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

## Workspace

A Bun workspace: `apps/web` (the web app), `packages/api` (the HTTP API),
`packages/git` (git access), `packages/cli` (`cb`, written in Blood),
`packages/mcp` (the hosted MCP server) and `packages/sdk` (the generated
client). `convex/` and `scripts/` are at the
root. Import another package by name (`@cobaltforge/api/auth`), never by a
relative path. Run `bun run check`, `bun run build` and `bun run test`
from the root.

## Effect

Server-side async code (server functions, anything that calls Convex or the git
store) is written with [Effect](https://effect.website) (v4). **Read
`apps/web/src/lib/effect/README.md` first**: it has the layout, how to add a service and
the rules. Components and `convex/` do not use Effect.

## HTTP API

The public API lives in `packages/api/src/`. **Read `packages/api/README.md` first.** It
says how to add an operation and which rules are tested. v1 only adds: the
OpenAPI snapshot and the generated reference pages are committed, so an API
change includes `bun scripts/api-snapshot.ts`, `bun scripts/api-docs.ts` and
`bun scripts/api-sdk.ts` (the committed TypeScript client in `packages/sdk/`).

## Checks

- `vp install` after pulling changes.
- `vp check --fix` formats, lints and applies safe fixes.
- Before finishing run `vpr check` (adds the full typecheck), `bun run test`, and `vpr build` when the web app changed.

## Commenti

Non aggiungere commenti nel codice. Niente commenti esplicativi, TODO o note inline; lascia solo direttive tecniche indispensabili già presenti.
