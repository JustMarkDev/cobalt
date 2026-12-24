# cobalt

A source-available, agent-native git forge. TanStack Start + Convex, git storage on [code.storage](https://code.storage), diffs and file trees from [Pierre](https://diffs.com).

## Run it

```sh
bun install
CONVEX_AGENT_MODE=anonymous bun run dev   # local Convex backend, no account needed
```

Open http://localhost:3000/dana. Without the settings below, the app runs on sample data in memory and forgets every write on restart.

To keep data in Convex, create the API's signing key and follow the commands it prints:

```sh
bun scripts/api-keys.ts http://localhost:3000
```

To enable sign-in (with the local backend, keep `CONVEX_AGENT_MODE=anonymous` in front):

```sh
bunx convex env set SITE_URL http://localhost:3000
bunx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
```

No email is sent yet: password reset links go to the Convex log.

`bun run build` then `bun run start` serves the production build.

## Layout

| Directory       | What it is                                                                                |
| --------------- | ----------------------------------------------------------------------------------------- |
| `apps/web/`     | The web app and the docs (`content/docs/`)                                                |
| `packages/api/` | The HTTP API; [read this first](packages/api/README.md)                                   |
| `packages/git/` | Git access                                                                                |
| `packages/cli/` | `cb`, the command line, and the MCP server; also [in Blood](packages/cli/blood/README.md) |
| `packages/ssh/` | [Git over SSH](packages/ssh/README.md)                                                    |
| `packages/sdk/` | The generated TypeScript client                                                           |
| `convex/`       | Convex functions and schema                                                               |
| `scripts/`      | Generators, benchmarks and [local testing](scripts/dev/README.md)                         |

Where a project came from (GitHub, GitLab, Codeberg, Gitea) is private: show it only in settings, never on public pages.

## Optional services

Each is off until configured.

| Service              | Settings                                                                  | Where          |
| -------------------- | ------------------------------------------------------------------------- | -------------- |
| Traces and logs      | `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS`               | App server     |
| Product events       | `POSTHOG_KEY`, `POSTHOG_HOST`                                             | Convex         |
| Erasure from PostHog | `POSTHOG_PERSONAL_KEY`, `POSTHOG_PROJECT_ID`                              | Convex         |
| Payments (Polar)     | `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_TEAM_5X`, `POLAR_PRODUCT_TEAM_10X` | Convex         |
| Git storage          | `PIERRE_ORG`, `PIERRE_PRIVATE_KEY`                                        | App server     |
| Shared rate limits   | `CONVEX_URL`, `API_STORE_SECRET` (the same secret on both)                | App and Convex |

Every plan limit is in `planLimits` in `packages/api/src/plans.ts`. Monthly totals: `bunx convex run forge/health:tallies '{"period":"2026-11"}'`.

## License

- **Server and web app:** Business Source License 1.1 (`LICENSE`). You can read the code and build integrations. Production use needs a commercial license, and self-hosting is not offered or supported. Each version converts to Apache-2.0 four years after it is published.
- **`packages/cli/` and `packages/sdk/`:** Apache-2.0.
- **Versions published before the change to BSL-1.1:** still available under AGPL-3.0-only to whoever received them.
- **Third-party components:** see `THIRD_PARTY_NOTICES.md`.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [CLA](CLA.md). Report security problems as [SECURITY.md](SECURITY.md) says.
