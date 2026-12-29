# Testing against real data, locally

These scripts check the whole forge on your machine with real GitHub data. They
run only against a `local:` or `dev:` Convex deployment, never production.

## Setup

1. Set up `.env.local` and `apps/web/.env.local` as in the main README, with the
   GitHub App and Code Storage keys and a 32-byte `CB_SECRETS_KEY`. Add
   `CB_TOKEN_KEYS` to keep users' GitHub tokens.
2. Use the **dev GitHub App** (Cobalt Forge Sync Dev), so tests never slow
   production's sync. After switching app, run
   `bun scripts/dev/use-installation.ts <installation id>`.
3. Prefer a local deployment, because a cloud one spends the team's quota:
   `bunx convex deployment create local --select`. Check that
   `VITE_CONVEX_SITE_URL` points at the local port and set the keys again.
4. Run `bun run dev`.

## Scripts

| Command                                                       | What it does                                                             |
| ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `bun scripts/dev/token.ts mark`                               | Creates an API token for `mark`                                          |
| `bun scripts/dev/check-import.ts mark/music-companion --sync` | Lists every difference from GitHub; read only                            |
| `bun scripts/dev/cli-smoke.ts`                                | Runs every `cb` command on a scratch repository, then deletes it         |
| `bun scripts/dev/seed-native.ts --fresh`                      | Rebuilds `mark/cobalt-native-lab` with changes, checks, runners and more |

To run pipelines, register a runner with
`cb runner register mac --labels ubuntu-latest,self-hosted`, then start it with
`CB_RUNNER_TOKEN=… cb runner start`.

Webhooks don't reach localhost: changes made on GitHub arrive with `--sync`,
`cb mirror sync` or the scheduled pull.

## Offline, with sample data

No Convex account, no Code Storage, no GitHub App:

1. `CONVEX_AGENT_MODE=anonymous bunx convex dev` runs the backend on this
   machine.
2. Put `CB_SAMPLE_GIT=1` in `.env.local`: git answers from a sample store in
   memory. It works only in development and only with a Convex on localhost.
   What you write to git is gone when the server restarts.
3. `bun scripts/dev/sample.ts` fills an empty database with the sample.

`cli-smoke.ts` and `seed-native.ts` use the built `cb`: run
`bun run --cwd packages/cli build:blood` first.

## Test repositories

- `mark/cobalt-e2e-playground`: linked to GitHub. **The only repository tests may
  write to there.**
- `mark/cobalt-native-lab`: only on cobalt. When `seed-native.ts` stops with a
  confirmation link, confirm it and run the script again.
