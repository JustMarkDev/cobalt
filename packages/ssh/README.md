# @cobaltforge/ssh

Git over SSH. A small server that signs people in by their public key and carries git to the web app's HTTPS git endpoint, so that access control, plan limits and push protection stay in one place (`packages/api/src/git-http.ts`).

```
git ──ssh──▶ packages/ssh ──HTTPS + shared secret──▶ /api/ssh/{auth,owner/name.git/…} ──▶ git-http.ts ──▶ code.storage
```

- `server.ts` is the SSH server (`ssh2`). It looks up the key's fingerprint at `POST /api/ssh/auth`, verifies the signature itself, then runs `git-upload-pack` or `git-receive-pack` for the person.
- `git.ts` is the bridge. A fetch is protocol version 2: each request is one HTTP call, with the `have` lines of earlier rounds repeated because HTTP forgets them, and the response-end packet HTTP adds is dropped. A push is protocol version 0: the request ends where the pack ends (`PackScanner.complete`), which nothing else tells the server.
- `backend.ts` is the HTTP side; `packages/api/src/ssh-bridge.ts` answers it.

Settings are in the docs: `apps/web/content/docs/getting-started/ssh.mdx`. Run: `bun packages/ssh/src/main.ts`. Tests use the `git` and `ssh` on the machine and are skipped without them.
