# cb

The `cobalt` command line (`cb`), written in [Blood](https://blood-lang.org). The
source is in `blood/`; `texts/` holds the help, the command list and the agent
skill it prints.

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

## Tests

- `bun run --cwd packages/cli test:blood` checks the code and runs its unit
  tests.
- `bun test packages/cli packages/mcp` runs the built `cb` against a sample
  server and compares what it prints, its exit codes and every request it sends
  with `blood/spec/`. Its MCP server must answer as the hosted one does. Build
  first: without `dist/cb` these tests skip, with a warning.

After an intended change of behaviour, or of the API's sample data, run
`CB_SPEC=update bun test packages/cli` and read the diff of `blood/spec/`.
The spec is recorded on macOS; three scenarios that print what the system says
are compared only there.

## Texts

`blood/texts.blood` is generated from `texts/` and from the hosted MCP server.
After changing one of them, or the version, run `bun run --cwd packages/mcp texts`
and build again.

## Releasing

Set the version in `package.json`, `blood/package.blood` and `texts/help.ts`, then
push the tag `cli-blood-v<version>`. `.github/workflows/cli-release.yml` builds and
tests every platform and publishes. The installer and `cb upgrade` take the newest
`cli-blood-v*` release. To try the archive for this machine:

```bash
bun scripts/cli-blood-release.ts
```

On Linux, build with `BLOOD_NO_RELR=1`, as the workflow does: without it `cb` does
not start where glibc is older than 2.36. The versions and SHA-256 sums of what
goes in are in `scripts/cli-blood-release.ts` and `scripts/cli-blood-curl.sh`.

## Good to know

- `cb env run` checks a `.env.schema` with the Varlock in `cb-tools/`. Built from
  source there is none, so it uses the `varlock` on your `PATH`, and stops if
  that is missing too.
- The `curl` in `cb-tools/` trusts Mozilla's certificates, not the machine's.
  Set `CURL_CA_BUNDLE` to use others.
- `cb mcp` answers one call at a time, and speaks the protocol up to 2025-11-25.
