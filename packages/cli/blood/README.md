# cb in Blood

The `cb` command line written in [Blood](https://blood-lang.org). The
TypeScript version stays in `../src`: it is what npm and the installer give, what
the other packages import, and what this one is compared with.

```bash
export PATH="$HOME/.blood/bin:$PATH"
(cd packages/cli/blood && blood pkg fetch)
bun run --cwd packages/cli build:blood
packages/cli/blood/dist/cb --help
```

It needs Blood 0.0.22 to build, and `curl` and `git` to run. A release carries
what else it needs in `cb-tools/`, beside `cb`: Varlock, and on Linux a static
`curl` for a machine that has none. HTTPS goes through curl because Blood's own
TLS is unaudited and says not to use it in production.

## Releasing

Push the tag `cli-blood-v<version>`, with the version of `../package.json`.
`.github/workflows/cli-blood-release.yml` builds and tests every platform and
publishes a prerelease with `RELEASE.md` as its notes, so the installer still gives the TypeScript version. To try the archive for this
machine:

```bash
bun run --cwd packages/cli build:blood
bun scripts/cli-blood-release.ts
```

On Linux, build with `BLOOD_NO_RELR=1`, as the workflow does: without it `cb` does
not start where glibc is older than 2.36.

The versions and SHA-256 sums of what goes in are in `scripts/cli-blood-release.ts`
and `scripts/cli-blood-curl.sh`.

## Tests

- `bun run --cwd packages/cli test:blood` checks the code and runs its unit
  tests.
- `bun test packages/cli/blood` runs both CLIs against the same sample server and
  compares what they print, their exit codes and every request they send. Build
  first: without `dist/cb` it skips, with a warning. It also tests `cb upgrade`,
  and the archive if `scripts/cli-blood-release.ts` has made one.

`texts.blood` (help, skill, completions, MCP tools) is generated from the
TypeScript. After changing one of those texts, or the version, run
`bun run --cwd packages/cli texts:blood`.

## Where it differs

- Without `CB_API` or a sign-in it says you are not signed in. The TypeScript
  one answers from sample data when it runs inside this repository.
- `cb env run` checks a `.env.schema` with the Varlock in `cb-tools/`. Built from
  source there is none, so it uses the `varlock` on your `PATH`, and stops if
  that is missing too.
- `cb upgrade` installs the newest `cli-blood-v*` release. Built from source it
  says to rebuild.
- The `curl` in `cb-tools/` trusts Mozilla's certificates, not the machine's.
  Set `CURL_CA_BUNDLE` to use others.
- `cb mcp` answers one call at a time, and speaks the protocol up to 2025-11-25.
