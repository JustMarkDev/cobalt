# Contributing

- Open an issue first for anything bigger than a fix.
- Sign the [CLA](CLA.md) by adding yourself to [`CONTRIBUTORS.md`](CONTRIBUTORS.md)
  in your first pull request. You keep ownership of your work.
- Follow the [code of conduct](CODE_OF_CONDUCT.md) and report security problems
  [privately](SECURITY.md).

## Set up

You need [Bun](https://bun.com); `devEngines` in `package.json` pins the version.

```sh
bun install
CONVEX_AGENT_MODE=anonymous bun run dev
bunx convex run seed:seed   # demo data, in a second terminal
```

The app is at http://localhost:3000/dana.

## Before you push

CI runs these:

```sh
bun run check
bun run test
bun run build
```

`bun run format` fixes formatting. If you change the HTTP API, also run:

```sh
bun scripts/api-snapshot.ts
bun scripts/api-docs.ts
bun scripts/api-sdk.ts
```

If you add or remove a dependency, run `bun scripts/third-party.ts`.

## Code

Read the guide for the area you touch first:

- HTTP API: `packages/api/README.md`
- Server-side async code: `apps/web/src/lib/effect/README.md`
- Convex: `convex/_generated/ai/guidelines.md`

Fix the cause of a lint error instead of disabling the rule. Add or update tests
with the change.

## Pull requests

Keep one change per pull request. The title must be a
[Conventional Commit](https://www.conventionalcommits.org), such as
`fix(api): ...`. Say what changed, why, and how you checked it.

`packages/cli/` and `packages/sdk/` are Apache-2.0; everything else is BSL-1.1.
Your contribution takes the license of its directory, as the CLA describes.
