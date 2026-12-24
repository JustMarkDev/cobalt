# @cobaltforge/ssh

Git over SSH. This server signs people in by public key and forwards git to the web app's HTTPS endpoint, which keeps access control, plan limits and push protection in one place.

```
git ──ssh──▶ packages/ssh ──HTTPS + shared secret──▶ /api/ssh ──▶ git-http.ts ──▶ code.storage
```

- `server.ts`: the SSH server; it checks the key and its signature.
- `git.ts`: turns SSH git traffic into HTTP requests, with protocol version 2 for fetches and version 0 for pushes.
- `backend.ts`: the HTTP side, answered by `packages/api/src/ssh-bridge.ts`.

Run it with `bun packages/ssh/src/main.ts`. Settings are in `apps/web/content/docs/getting-started/ssh.mdx`. Tests need `git` and `ssh` and are skipped without them.
