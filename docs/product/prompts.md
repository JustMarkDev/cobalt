# Prompts for the five releases

Copy one block per agent session. Each phase block contains `[shared context]` where the Shared context block above goes: copy both, in that order. `docs/product/scope.md` is the source of truth for what is in and out.

**How to run them**

- One session per phase. Do not run two phases in parallel.
- Inside a phase, one deliverable at a time, commit per deliverable, checks before moving on.
- If an operation is missing, add it to the API. Never fake data in the UI.
- Stop at the end of a phase and report before starting the next.

---

## Shared context — prepend to every phase

```text
You are working in /Users/mark/Projects/cobalt, a Bun workspace.

Read before touching code:
- AGENTS.md and CONTRIBUTING.md
- docs/product/scope.md — the product decisions. This prompt implements one release of it.
- docs/parity/github.md — reference inventory only, not a to-do list.
- convex/_generated/ai/guidelines.md — before any Convex change.
- apps/web/src/lib/effect/README.md — before any server-side Effect change.
- packages/api/README.md — before adding or changing an API operation.

Stack: apps/web is TanStack Start; packages/api is the HTTP API and operation registry; packages/git wraps git storage; packages/cli is `cb` and the MCP server; packages/sdk is generated; convex/ holds schema and functions.

Rules:
- Import workspace packages by name (`@cobaltforge/api/...`), never relative paths.
- Server-side async code uses Effect v4; components and `convex/` do not.
- The web calls API operations through `loadOp`, `useOp`, `useOpMaybe` and `useWrite` in apps/web/src/lib/forge.ts. Never add mock data or hardcoded fixtures to a screen.
- If an operation you need does not exist, add it to the registry in packages/api/src/ops/, with validation, tests and docs.
- Any API change requires: bun scripts/api-snapshot.ts, bun scripts/api-docs.ts, bun scripts/api-sdk.ts.
- Any Convex schema change needs a migration path for existing rows and tests.
- Follow existing UI patterns in apps/web/src/components/forge and apps/web/src/components/ui. Reuse the icon set already imported in the file. No new design language.
- Accessibility is part of done: keyboard, focus rings, aria labels, dark/light, mobile.
- No dead controls. If something is not wired, do not render it.
- Keep changes scoped. Do not rewrite working screens or touch unrelated files.
- No new dependencies without asking.

Verification before you report done:
- bun run check
- bun test
- bun run build
- bun run test:convex (for API and Convex changes)

Working style: smallest shippable change first. After each deliverable run the checks, say what changed, commit, continue. Do not leave TODO stubs.
```

---

## Phase 1 — “Work” (P0)

Goal: from the web you can open, review and close a change without cloning, and browse a repository properly.

```text
[shared context]

GOAL
Deliver the web baseline: a single work queue, the full change lifecycle in the browser, refs, file editing, file history and blame, entity search, issue essentials, follow levels and account security.

DELIVERABLES, in this order

1. Work queue at /work.
   - Add an aggregate operation `work.list` (and `work.counts`) that composes: inbox items, notifications, assigned issues, review requests, approvals, confirmations, failed pipelines. Filters: repo, type, state, author, label. Cursor pagination.
   - UI: "Needs you" above the fold, "Everything" below, notifications third. Keyboard navigation, bulk read, links to the subject.
   - Redirect /dashboard and /inbox to /work. Remove the old dashboard composition.

2. Change lifecycle in the web.
   - Create: branch picker (from `git.refs`), title, description, draft, base. Calls `changes.create`.
   - Detail actions: edit title/body, mark ready, approve / request changes / comment (review form with inline comments), abandon, close. Calls `changes.update` and `reviews.create`.
   - Surface API errors inline; no silent failures. Keep the patch-set, stack and landability behaviour intact.

3. Refs.
   - New operation `git.refs` returning branches and tags with sha, name, isDefault.
   - Refs sheet in the code tab: search, branch/tag tabs, switch, compare. `?ref=` in the URL.
   - Propagate `ref` to tree, blob, commits, history, diff, raw and download. Missing ref is a 404 page, not a crash.

4. File editing.
   - New operation `files.put` (create, update, delete) with path, content, message, branch, base sha and an optional "open a change" flag. Respect access rules and policy. Return 409 on stale base.
   - UI: edit, new file, delete; plain editor with markdown preview; commit message; target branch; "open a change" toggle.
   - Tests for permissions, conflicts and path traversal.

5. Blame and history.
   - Use `git.blame` to render a per-line panel with author, date, commit, change and model when present. Merge the existing line-provenance UI into it; do not keep two panels.
   - Per-file history via `git.commits?path=…`, with links to commit and change.

6. Search entities.
   - `/search` with tabs: repositories, issues, changes, people. Uses `search.query`, qualifiers, cursor pagination, empty and error states.
   - Command palette searches the same entities and jumps to results.

7. Issue essentials.
   - Label editor (create, edit, delete, colours), assignee picker, close reason (completed / not planned), real filters and sort, pagination.
   - Milestones: new `milestones.*` operations and a single progress view.
   - Issue templates from `.github/ISSUE_TEMPLATE/` and `.cobalt/ISSUE_TEMPLATE/` (markdown only).

8. Follow at three levels.
   - Watch states: all, participating, none, on repository, issue and change.
   - Wire to notifications and the work queue.

9. Account security.
   - Settings section `security`: password, TOTP 2FA with recovery codes, passkeys, SSH keys, active sessions with revoke, security log.
   - Use the auth stack already in the repo; no custom crypto.

10. Cleanup required by the plan.
   - Merge account settings into Profile, Connections, Agents, Runners, Preferences, Security, Plan.
   - Merge repository settings into General, Rules, Workflow, Connections, Secrets, Runners.
   - Remove dead controls: fake mirror switch, unsaved repo integration forms, privacy export/delete buttons, hardcoded dashboard reconnect, fake contact sales, wiki toggle, /compare redirect.
   - Move insights into an Activity sheet; downloads target into the profile.

OUT OF SCOPE
Fork, global code search, trust scanning, merge queue, teams, projects.

DONE WHEN
- A new user can sign in, open /work, create a change from a branch, review it, approve it and land it, all in the browser.
- A user can switch branch, edit a file, open a change from the edit, view blame and history.
- Search returns repositories, issues, changes and people.
- Issue labels, assignees, milestones and templates work.
- 2FA, passkeys, SSH keys and sessions work.
- No dead control remains in the touched screens; bun run check, bun test and bun run build pass.
```

---

## Phase 2 — “Open” (P0)

Goal: someone outside the team can fork, contribute and be recognised, without an invite.

```text
[shared context]

GOAL
Deliver the open-source path: forks, changes from forks, first-time contributor approval, CODEOWNERS, sub-issues, reactions and lock, topics and minimal moderation, profile as code, achievements.

DELIVERABLES, in this order

1. Fork model.
   - Schema: `forkedFrom`, `networkRoot`, `forks` count, fork visibility and owner. Migrate existing repos as roots.
   - Operations: `repos.fork`, `repos.forks.list`, `repos.fork.sync`, `repos.detach`.
   - Copy all branches and tags, history and default branch. A private upstream forks only private; public forks are public or private.
   - Fork owner controls the fork; upstream cannot delete it. Storage is charged to the fork owner.
   - Dialog Fork (owner, name, visibility) and Forks sheet (list, sync, detach) in the repo header.

2. Changes across repositories.
   - Add `headRepoId` to changes, distinct from the base repo. Patch sets reference the head repo; reviews, policy, checks and landability belong to the base repo.
   - Create a change from a fork branch. UI chip "from owner/repo". Checks run without upstream secrets. Deleting the fork branch never deletes the contributor's branch.
   - Tests for permissions, checkout, diff and landing.

3. First-time contributor approval.
   - Policy rule `fork.first_time_approval`, on by default. Banner on the change with "Approve runs", audit entry, and a way to disable per repo.

4. CODEOWNERS.
   - Parse `.github/CODEOWNERS`, `CODEOWNERS`, `docs/CODEOWNERS`: patterns, `@user`, `@org/team`, comments, errors with line numbers.
   - Request reviews automatically; required review when policy says so. Combine with the existing `path_owners` rule; CODEOWNERS is input, policy is the engine. Tests for parsing and matching.

5. Sub-issues, one level.
   - `parentId` on issues, progress on the parent, no cycles, no arbitrary depth. API and UI.

6. Reactions and lock.
   - Fixed reaction set on issues, changes and comments.
   - Lock with reason: owners and admins only, blocks new comments, visible banner, audit entry.

7. Topics and minimal moderation.
   - Topics on repositories, editable in settings, filterable in Discover.
   - Report content, block a user, temporary interaction limits. Minimal UI, audit entries.

8. Profile as code.
   - `profile.md` with frontmatter (name, bio, status, links, pinned, show_achievements) and markdown body. Source of truth for the public profile.
   - Limits: 16 KB, max 6 pinned, max 10 links, sanitized markdown, no HTML or JS, images only from uploads or allowlisted hosts.
   - API and `cb profile edit`; validation errors with field pointers; versioned history.
   - Render on /$handle; editor in settings/profile.

9. Achievements.
   - Eight badges computed from facts: first land, stack builder, reviewer, maintainer, verified, agent-assisted, secret hunter, fork bridge.
   - Idempotent computation, backfill, privacy toggle, profile rendering. No points, levels or leaderboards.

OUT OF SCOPE
Global code search, trust scanning, merge queue, teams, projects.

DONE WHEN
- Two accounts complete: fork a repo, push a branch, open a change upstream, first-time approval appears, checks run without secrets, the change lands.
- CODEOWNERS requests the right reviewer; sub-issue progress updates; reactions and lock work.
- A profile.md renders on /$handle, invalid files show field errors, and badges appear when earned.
- bun run check, bun test, bun run build and bun run test:convex pass.
```

---

## Phase 3 — “Find & Trust” (P0)

Goal: you can find code across the forge and decide whether to trust it.

```text
[shared context]

GOAL
Deliver global code search and the Trust layer: secret scanning, AI security review, quality gates, formal verification evidence, dependency advisories and updates, the Trust sheet and the Trust card.

DELIVERABLES, in this order

1. Global code search.
   - `fileIndex` table: repo, path, ref, sha, tokens, size, language, updated. One row per file.
   - Index on push in the background; backfill command; reindex on demand. Skip binaries and files over 1 MB.
   - Operation `search.code` with `q`, `repo:`, `org:`, `path:`, `lang:`, `branch:`, quoted phrases. Filter by readable repos and access rules at query time; the index is never a shortcut.
   - Results: file, line, preview, grouped by repo, link to the blob at the right ref. Ranking: path/name, exact matches, tokens, recency.
   - UI: Code tab in /search; palette integration; "in this repo" shortcut.
   - Tests: two users with different access see different results; hidden paths never appear.

2. Secret scanning and push protection.
   - Rule set (tokens, keys, passwords), scan on push and on change diffs.
   - Block the push with file and line, never the value. Override requires a reason and writes audit.
   - Surface alerts in the Trust sheet and on the change.

3. AI security review.
   - Reviewer agent on changes, findings normalized to the existing findings model with severity, file, line, explanation and suggested fix.
   - Deduplicate with human findings; show the agent receipt. No separate product surface.

4. Quality gates.
   - Ingest lint, typecheck, test and coverage as checks. Coverage from the test report.
   - Policy can require checks and minimum coverage. Trust card shows pass/fail and delta.

5. Formal verification evidence.
   - Evidence kind `proof`: tool (TLA+, Dafny, Lean, Kani, other), statement, artifact, check, commit.
   - Policy can require a proof for paths. Render in Trust card and Trust sheet. No verifier built in.

6. Dependencies.
   - Parse lockfiles (bun, npm, cargo, go, python) and query OSV. Store advisories per repo with severity and fixed version.
   - Trust sheet list: vulnerable, outdated, updated. "Update" opens a change with the bump (agent or bot); policy decides auto-merge.
   - No config file, no schedules UI, no grouped-update configuration.

7. Trust sheet, Trust card, policy.
   - Trust sheet per repo: Alerts, Quality, Dependencies, Provenance.
   - Trust card in change Overview: checks, findings, tests, coverage, proof, secrets, dependency delta, provenance.
   - Policy `trust.require`: checks, coverage, proof, no high findings, no secrets, no vulnerable dependencies. Landability explains each unmet requirement.
   - Alerts that concern a person appear in /work.

8. Signed commits.
   - Verify SSH signatures on commits, show verified/unverified in commit and change, policy can require verified.

OUT OF SCOPE
CodeQL or AI Scan clones, SBOM product, security campaigns, public advisories, merge queue, teams.

DONE WHEN
- A symbol search across two repos returns results filtered by permissions.
- Pushing a fake secret is blocked; the override is audited.
- A change with failing tests or low coverage is blocked by policy and explains why.
- A proof evidence satisfies a policy requirement.
- A vulnerable dependency appears in the Trust sheet and "Update" opens a change.
- bun run check, bun test, bun run build and bun run test:convex pass.
```

---

## Phase 4 — “Team” (P1)

Goal: a team can migrate without missing GitHub’s day-to-day.

```text
[shared context]

GOAL
Deliver team workflow: merge queue, auto-merge, conflicts, revert, issue milestones and saved filters, pipeline dispatch and artifacts, environments, release completion, webhooks UI, OAuth apps, org people and teams, saved views.

DELIVERABLES, in this order

1. Landing workflow.
   - Merge queue per branch: enqueue, order, requeue on failure, cancel, UI in the change and in Pipelines.
   - Auto-merge when landable; policy controls it.
   - Conflict editor in the browser for simple conflicts, with commit of the resolution.
   - Revert: one click, opens a change.
   - Auto-delete branch after land as a Workflow setting; never for fork branches.

2. Issues advanced.
   - Milestones CRUD with progress; saved filters; pagination; sub-issue progress in lists.
   - Bulk actions: label, assignee, milestone, close.

3. Pipelines.
   - Manual dispatch with typed inputs from the workflow file.
   - Artifacts: upload/download, retention, list on the run.
   - Environments: reviewers, approvals, per-environment secrets, deployment history.

4. Releases.
   - Edit and delete, draft and prerelease flags, automatic notes from landed changes, immutable releases, tags in the same screen.

5. Webhooks and apps.
   - Repo and org webhooks UI: create, edit, deliveries, redeliver, ping, rotate secret.
   - OAuth apps: register, client id/secret, redirect URIs, scopes, revoke.

6. Organization.
   - People & teams: flat teams with members and repo access, outside collaborators per repo, org rules, 2FA requirement for members.
   - Billing link to the portal; no invoices in-app.

7. Saved views.
   - Save filters in /work, per account, with a name and a default.

OUT OF SCOPE
Projects, wiki, discussions, packages, pages, codespaces, marketplace, forks changes (already done), new trust scanners.

DONE WHEN
- Two changes queue and land in order; a failing queue entry requeues correctly.
- A workflow runs with inputs and its artifact downloads from the run page.
- A release is edited, gets automatic notes and is immutable.
- A webhook delivery can be inspected and redelivered.
- A team is created, granted a repo and appears on the org page.
- bun run check, bun test, bun run build and bun run test:convex pass.
```

---

## Phase 5 — “Surface” (P2)

Goal: polish, insight and the remaining account surface.

```text
[shared context]

GOAL
Finish the surface: activity and insights, profile consolidation, billing and usage, accessibility and appearance, performance and cleanup. SSO only if an enterprise customer requires it.

DELIVERABLES

1. Activity sheet.
   - Charts for pulse (issues, changes, commits), contributors, downloads by platform, commit frequency, traffic if data exists. No invented data.
   - One sheet from the repo About panel; remove the old Insights page.

2. Profile consolidation.
   - Overview contains bio, profile.md, achievements, pinned and top repositories, contribution graph. Remove the separate Repositories tab.
   - Editor for profile.md in settings/profile with preview and validation.

3. Billing and usage.
   - Plan, seats, storage and transfer usage, invoice history and portal link, cancellation and read-only window. No fake submit.

4. Accessibility and appearance.
   - Theme, contrast, reduced motion, tab size, keyboard shortcuts page. Audit the main flows with keyboard only.

5. Enterprise, only if needed.
   - SAML SSO and SCIM behind a flag; otherwise stop and harden.

6. Cleanup.
   - Remove the design page from public navigation, delete dead routes and unused operations, update docs and screenshots.
   - Run the full suite and a manual pass on every screen.

DONE WHEN
- No dead route or dead control remains.
- All screens pass a keyboard-only pass and dark/light.
- bun run check, bun test, bun run build and bun run test:convex pass.
```

---

## One prompt to run them in order

Use this only if you want a single long-running session; otherwise one phase per session is safer.

```text
[shared context]

Execute the plan in docs/product/scope.md in five phases:

1. Work — web baseline.
2. Open — fork, cross-repo changes, CODEOWNERS, profile as code, achievements.
3. Find & Trust — global code search, secret scanning, AI review, quality gates, formal evidence, dependencies, Trust sheet.
4. Team — merge queue, issues advanced, pipelines, releases, webhooks, org.
5. Surface — activity, profile, billing, accessibility, SSO if required.

Start with Phase 1. Work one deliverable at a time, commit after each, run bun run check, bun test and bun run build before moving on. At the end of each phase, stop and report: what shipped, what is still open, operations added, migrations, tests, and any decision you need from me. Do not start the next phase until I confirm.

Do not implement anything listed under “Non fare” in docs/product/scope.md. Do not fake data. Do not leave dead controls.
```
