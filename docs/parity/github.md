# GitHub ⇄ cobalt — mappa di pagine e feature, e gap per la parità

**Data:** 29 novembre 2026
**Scope GitHub:** github.com (Cloud). GitHub Enterprise Server, Mobile, Desktop e Marketplace restano fuori dal perimetro salvo nota.
**Fonti:** docs.github.com (alberi articoli di repositories, pull-requests, issues, organizations, account-and-profile), github.com/features, changelog Universe 2026; codice in `apps/web/src`, `packages/api/src`, `packages/cli/src`, `convex/`.
**Stato cobalt:** nessuna schermata è più su mock — tutto passa dall'API (`apps/web/src/lib/forge.ts`) o, senza backend, dalla sample API. Solo `/design` usa campioni. Il README che parla di `apps/web/src/mock/` è datato.

> Questo documento è l'inventario, non il piano. Cosa costruire, cosa unire e cosa non fare è deciso in [../product/scope.md](../product/scope.md).

---

## TL;DR

- GitHub: **~17 superfici**, **~240 schermate**, ~2.000 controlli.
- cobalt: **~50 route** (`apps/web/src/routes`), **~55 schermate** contando tab e sezioni, **220 operazioni API** (229 `operationId` nello snapshot OpenAPI), **88 tabelle Convex**, 18 gruppi di comandi `cb`, 21 tool MCP.
- Parità stimata: **~50% delle schermate**, **~65% del modello dati/API**. Il divario non è nel backend (che è più avanti della UI) ma nelle schermate che non sono ancora state costruite sopra API già esistenti.
- I 10 gap che pesano di più:
  1. nessun **branch/tag switcher** e nessuna pagina **branches/tags** (il backend accetta `ref`, ma non esiste `git.refs` per elencarli);
  2. nessuna **modifica di file dal web** (edit, new, upload, delete, rename) e nessun **blame/history per file**;
  3. nessuna **ricerca globale** (esiste `search.query`, manca la pagina);
  4. **watch/subscribe** e **fork** assenti (solo contatori);
  5. **issue**: niente milestone, template/form, tipi, sub-issue, dipendenze, pin;
  6. **PR/changes**: aprire, chiudere, marcare ready, approvare o chiedere modifiche **non si può fare dal web** (solo CLI/API); niente merge queue, auto-merge, CODEOWNERS, editor conflitti, merge method per-change (è solo policy di repo);
  7. **packages, pages, codespaces, wiki, discussions, projects** assenti;
  8. **sicurezza account**: niente 2FA/passkey, SSH/GPG keys, sessioni, security log;
  9. **org**: niente UI per team, outside collaborators, ruoli, webhooks, rulesets (i team esistono solo come API);
  10. **insights**: quattro viste (download, commit, contributor, piattaforme) contro le dieci di GitHub.

---

## Legenda

| Simbolo | Significato                                                                 |
| ------- | --------------------------------------------------------------------------- |
| ✅      | Parità: c'è e copre lo stesso caso d'uso                                    |
| 🟡      | Parziale: c'è, ma manca una parte o è solo API                              |
| ⛔      | Assente                                                                     |
| 🔵      | Diverso per scelta: copre il caso d'uso con un altro modello (non è un gap) |
| ⭐      | Ce l'abbiamo e GitHub no (o non così bene)                                  |

Priorità: **P0** = senza questa non si dice "forge completo"; **P1** = parità percepita da un team; **P2** = parità di lungo periodo; **P3** = opzionale o fuori perimetro.

---

## 1. Scorecard

Stime qualitative sul numero di schermate/funzioni, non sulle righe di codice.

| Area                          | Schermate GitHub | Schermate cobalt | Copertura | Nota                                                                         |
| ----------------------------- | ---------------: | ---------------: | --------: | ---------------------------------------------------------------------------- |
| Chrome globale e navigazione  |               17 |                6 |      ~35% | mancano search, issues/PR globali, projects, gists, stars                    |
| Profilo utente                |               11 |            3 tab |      ~40% | mancano README profilo, pinned, followers/following list                     |
| Impostazioni account          |               24 |                9 |      ~35% | manca tutta la parte security                                                |
| Organizzazione                |               27 |                8 |      ~30% | pagina pubblica + 5 sezioni impostazioni, niente team UI                     |
| Repository — code             |               20 |                9 |      ~45% | niente ref switch, edit, blame                                               |
| Issues                        |               14 |                6 |      ~45% | mancano milestone, form, sub-issue, tipi                                     |
| Pull requests / Changes       |               18 |               12 |      ~55% | patch set e landing sono più ricchi, ma creazione e review sono solo CLI/API |
| Actions / Pipelines           |               14 |                6 |      ~50% | mancano environments UI, cache, artifacts UI, dispatch                       |
| Releases                      |                8 |                5 |      ~65% | mancano draft/prerelease espliciti, note auto, immutabilità                  |
| Projects / Wiki / Discussions |               12 |                1 |      ~10% | solo un toggle "Wiki" nelle impostazioni                                     |
| Security e supply chain       |                9 |                1 |      ~10% | solo provenance                                                              |
| Insights                      |               10 |                4 |      ~25% | download, commit, contributor, piattaforme                                   |
| Impostazioni repository       |               20 |                9 |      ~50% | policy engine nostro, ma mancano webhooks, environments, deploy keys         |
| Notifiche                     |                5 |                2 |      ~45% | box del dashboard, filtri/snooze no                                          |
| Ricerca e discovery           |               10 |                2 |      ~20% | Discover e command palette                                                   |
| Social                        |                8 |                3 |      ~35% | follow e star; mancano fork, watch, gist, sponsors                           |
| Ecosistema e API              |               12 |                7 |      ~60% | REST + CLI + MCP; mancano GraphQL, Apps, Marketplace                         |
| AI e agenti                   |               10 |               12 | **>100%** | siamo avanti; GitHub recupera con Copilot app                                |
| Enterprise                    |                8 |                1 |      ~10% | audit log; niente SSO/SCIM/EMU                                               |

---

## 2. Mappa GitHub → cobalt, superficie per superficie

### 2.1 Chrome globale

| GitHub                                    | URL                                                | Cosa fa                                                             | cobalt                                                                                         | Prio   |
| ----------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------ |
| Home feed                                 | `/`                                                | Feed "For you" + following, repo suggerite                          | 🟡 landing marketing; il feed è in `/dashboard`                                                | P2     |
| Dashboard                                 | `/dashboard`                                       | Top repo, attività, team, feed                                      | 🟡 rail repo + inbox + KPI + grafici; manca il feed sociale (`components/forge/dashboard.tsx`) | P2     |
| Ricerca globale                           | `/search`                                          | Code, repo, issue, PR, discussion, commit, people, packages, topics | ⛔ esiste solo `search.query` lato API e la ricerca docs                                       | **P0** |
| Command palette                           | `Ctrl/Cmd K`                                       | Navigazione e azioni                                                | ✅ "Go to" in `chrome.tsx`                                                                     | —      |
| I tuoi issue                              | `/issues`                                          | Lista cross-repo con filtri e saved views                           | ⛔ solo per repo                                                                               | P1     |
| Le tue PR                                 | `/pulls`, `/pulls/inbox`                           | Lista cross-repo + inbox "what needs me"                            | 🟡 `/inbox` è un redirect a `/dashboard?box=unread`; la coda unificata è nel dashboard         | P1     |
| Notifiche                                 | `/notifications`                                   | Inbox con filtri, done, snooze                                      | 🟡 box del dashboard + API `notifications.*`                                                   | P1     |
| Projects                                  | `/projects`                                        | Tabelle, board, roadmap                                             | ⛔                                                                                             | P2     |
| Discussions                               | `/discussions`                                     | Forum per org/repo                                                  | ⛔                                                                                             | P2     |
| Explore / Trending / Topics / Collections | `/explore`, `/trending`, `/topics`, `/collections` | Scoperta                                                            | 🟡 `/discover` con Projects/People, ricerca, facet categoria e linguaggio, sort                | P2     |
| Marketplace                               | `/marketplace`                                     | Azioni e app                                                        | ⛔                                                                                             | P3     |
| Codespaces                                | `/codespaces`                                      | Dev environment cloud                                               | ⛔                                                                                             | P3     |
| Stars                                     | `/stars`                                           | Repo stellati, liste                                                | ⛔                                                                                             | P2     |
| Watching                                  | `/watching`                                        | Repo e issue sottoscritti                                           | ⛔                                                                                             | P1     |
| Gists                                     | `/gists`                                           | Snippet                                                             | ⛔                                                                                             | P3     |
| Sponsors                                  | `/sponsors`                                        | Finanziamenti                                                       | ⛔                                                                                             | P3     |
| New / Import                              | `/new`, `/new/import`                              | Crea repo, import, gist, org                                        | ✅ `/new` crea o importa (GitHub, GitLab, Codeberg, Gitea; Gitea "planned")                    | —      |
| Profilo / org switcher                    | menu utente                                        | Cambio contesto                                                     | ✅ account switcher in `chrome.tsx`                                                            | —      |

### 2.2 Profilo utente

| GitHub                                     | Cosa fa                                                                 | cobalt                                                                                                                | Prio |
| ------------------------------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---- |
| Overview                                   | Bio, README profilo, pinned, contribution graph, attività, achievements | 🟡 bio/"Now", grafico, releases, downloads, agent share; ⛔ README profilo, pinned, achievements (`profile-view.tsx`) | P2   |
| Repositories                               | Repo con filtri, sort, linguaggi                                        | ✅ tab Repositories                                                                                                   | —    |
| Activity                                   | Timeline contributi                                                     | ✅ tab Activity                                                                                                       | —    |
| Stars                                      | Repo stellati                                                           | ⛔                                                                                                                    | P2   |
| Projects                                   | Project dell'utente                                                     | ⛔                                                                                                                    | P2   |
| Packages                                   | Package pubblicati                                                      | ⛔                                                                                                                    | P2   |
| Followers / Following                      | Liste con ricerca                                                       | 🟡 contatori + follow/unfollow, ⛔ liste                                                                              | P2   |
| Status / pronouns / social links / hire me | Campi profilo                                                           | ⛔ solo name, email, handle, bio                                                                                      | P2   |
| Organizzazioni                             | Appartenenza pubblica                                                   | 🟡 visibile nella pagina org, non nel profilo                                                                         | P2   |
| Profilo privato                            | Nasconde attività                                                       | 🟡 privacy contributi e discoverability                                                                               | P1   |

### 2.3 Impostazioni account (`/settings/*`)

| GitHub                      | Cosa fa                                                     | cobalt                                                              | Prio   |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------- | ------ |
| Public profile              | Avatar, nome, bio, social, status                           | 🟡 name, email, handle, bio (`settings/$section.tsx`)               | P1     |
| Account                     | Cambio username, export, delete                             | 🟡 delete/export sotto "Plan and data"; ⛔ cambio handle            | P1     |
| Appearance                  | Tema, tab size, emoji skin                                  | 🟡 tema dark/light in `lib/theme.ts`, ⛔ pagina                     | P2     |
| Accessibility               | Contrasto, motion, tastiera                                 | ⛔                                                                  | P2     |
| Notifications               | Email, watching, participations                             | ✅ preferenze per categoria + digest (`settings/$section.tsx:924+`) | —      |
| Billing and plans           | Piano, fatture, metodi di pagamento                         | 🟡 piano e usage; checkout Polar, ⛔ fatture                        | P2     |
| Emails                      | Primaria, backup, commit email                              | 🟡 una email; ⛔ multiple/commit email                              | P1     |
| Password and authentication | Password, 2FA, passkey, security keys, sessioni             | ⛔ 2FA/passkey/sessioni                                             | **P0** |
| SSH and GPG keys            | Chiavi per git e commit firmati                             | ⛔                                                                  | **P0** |
| Organizations               | Org di cui fai parte                                        | 🟡 via account switcher                                             | P2     |
| Repositories                | Repo personali, default branch                              | ✅ `/dashboard`                                                     | —      |
| Codespaces                  | Editor cloud                                                | ⛔                                                                  | P3     |
| Copilot / Models            | AI                                                          | ⭐ sostituito da agenti, machine e token                            | —      |
| Actions (runners)           | Runner personali                                            | ✅ Machines e tokens + Runners                                      | —      |
| Pages                       | Siti statici                                                | ⛔                                                                  | P3     |
| Packages                    | Registry                                                    | ⛔                                                                  | P2     |
| Applications                | OAuth app autorizzate, GitHub App installate                | 🟡 `authorizations.list/revoke`; ⛔ pagina OAuth app nostre         | P2     |
| Developer settings          | GitHub Apps, OAuth Apps, PAT fine-grained/classic, webhooks | 🟡 token API (`tokens.*`), ⛔ app e webhook UI                      | P2     |
| Saved replies               | Risposte predefinite                                        | ⛔                                                                  | P3     |
| Blocked users / moderation  | Blocchi e limiti                                            | ⛔                                                                  | P2     |
| Security log                | Eventi di sicurezza                                         | 🟡 audit org, ⛔ log personale                                      | P2     |
| Sponsorships                | Introiti sponsor                                            | ⛔                                                                  | P3     |
| Privacy / data              | Export, cancellazione                                       | 🟡 privacy page; export e delete veri sono sotto Plan and data      | —      |
| Sessions / devices          | Dispositivi connessi                                        | ⛔                                                                  | P1     |

### 2.4 Organizzazione

**Pagine pubbliche**

| GitHub        | Cosa fa                    | cobalt                                            | Prio |
| ------------- | -------------------------- | ------------------------------------------------- | ---- |
| Overview      | README org, pinned, people | 🟡 descrizione, repo, people (`organization.tsx`) | P1   |
| Repositories  | Repo con filtri            | ✅                                                | —    |
| People        | Membri con ruoli           | ✅                                                | —    |
| Teams         | Team e membri              | ⛔ (API `teams.*` pronta)                         | P1   |
| Projects      | Project org                | ⛔                                                | P2   |
| Packages      | Package org                | ⛔                                                | P2   |
| Discussions   | Forum org                  | ⛔                                                | P2   |
| Org dashboard | Feed attività              | ⛔                                                | P2   |

**Impostazioni organizzazione**

| GitHub                         | Cosa fa                                                          | cobalt                                | Prio |
| ------------------------------ | ---------------------------------------------------------------- | ------------------------------------- | ---- |
| General                        | Nome, dominio verificato, rinomina, archivia, elimina            | 🟡 nome e descrizione                 | P1   |
| Member privileges              | Permessi base, creazione repo, fork, visibilità, pages, projects | 🟡 policy per repo, non per org       | P1   |
| Members / invitations          | Inviti, ruoli, rimozioni                                         | ✅ Members                            | —    |
| Teams                          | Creazione, nesting, maintainer, repo access                      | ⛔ UI                                 | P1   |
| Outside collaborators          | Collaboratori esterni                                            | ⛔                                    | P1   |
| Roles                          | Ruoli predefiniti e custom                                       | 🟡 owner/admin/member                 | P2   |
| Billing and plans              | Posti, fatture, metodi                                           | 🟡 piano, seats, checkout; ⛔ fatture | P2   |
| Repository → Rulesets          | Regole org-wide su branch/tag/push                               | ⛔ (policy per repo)                  | P2   |
| Repository → Custom properties | Metadati e targeting                                             | ⛔                                    | P3   |
| Actions → General              | Permessi, fork PR, retention                                     | 🟡 runner e pipeline, ⛔ policy org   | P2   |
| Actions → Runners / groups     | Runner condivisi                                                 | 🟡 runner per repo                    | P2   |
| Secrets / variables            | Segreti e variabili org                                          | ⛔ org-level                          | P1   |
| Webhooks                       | Hook org                                                         | ⛔ UI (API repo-level c'è)            | P2   |
| GitHub Apps / OAuth apps       | App installate, restrizioni                                      | ⛔                                    | P2   |
| Personal access tokens         | Policy e richieste                                               | 🟡 token personali                    | P2   |
| Audit log                      | Eventi org, export, streaming                                    | ✅ Audit log                          | —    |
| Security                       | Code security, secret scanning, 2FA requirement                  | ⛔                                    | P1   |
| Authentication security        | Richiesta 2FA per i membri                                       | ⛔                                    | P1   |
| Verified domains               | Verifica DNS                                                     | ⛔                                    | P2   |
| Integrations                   | Slack, Teams, ecc.                                               | 🟡 integrations panel                 | P2   |

### 2.5 Repository

#### 2.5.1 Header e tab

| GitHub                                                                                  | cobalt                                                                               | Prio                                                                  |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Tab: Code, Issues, Pull requests, Actions, Projects, Wiki, Security, Insights, Settings | 🟡 Code, Issues, Changes, Pipelines, Releases, Insights, Settings (`repo-shell.tsx`) | **P0** per il branch switcher nel Code; P1 per Projects/Wiki/Security |
| Watch / Fork / Star                                                                     | 🟡 star ✅; fork è solo un gate di sign-in; watch assente                            | **P0**                                                                |
| Visibilità, rename, transfer, archive, delete                                           | 🟡 visibilità, transfer, delete; ⛔ archive                                          | P1                                                                    |
| Releases e packages in sidebar                                                          | 🟡 Releases tab, ⛔ sidebar e packages                                               | P2                                                                    |
| Topics, website, social preview                                                         | 🟡 website in About, ⛔ topics e preview                                             | P2                                                                    |
| Languages bar                                                                           | ✅ `Languages` in `repo-about.tsx`                                                   | —                                                                     |
| Contributors, community files                                                           | ✅ contributors; 🟡 code of conduct/security file                                    | P2                                                                    |
| Cite / license                                                                          | ✅ license viewer                                                                    | —                                                                     |
| Fork network / upstream sync                                                            | 🟡 mirrors e provider sync, ⛔ fork                                                  | P1                                                                    |

#### 2.5.2 Code tab e file

| GitHub                                             | cobalt                                                    | Prio   |
| -------------------------------------------------- | --------------------------------------------------------- | ------ |
| File tree                                          | ✅ albero e cartelle in `repo-code-browser.tsx`           | —      |
| Branch selector                                    | ⛔ nessuna UI e nessuna API `git.refs` per elencare i ref | **P0** |
| Go to file                                         | ✅ modale con ricerca                                     | —      |
| Last commit per riga dell'albero                   | ✅                                                        | —      |
| Commit bar                                         | ✅ ultimo commit, checks, history                         | —      |
| README + LICENSE + altri doc                       | ✅ README/LICENSE, 🟡 solo questi                         | P1     |
| Markdown render, immagini, PDF, notebook, CSV, STL | 🟡 markdown e immagini                                    | P2     |
| Evidenziazione, word wrap, temi                    | ✅ Pierre                                                 | —      |
| Selezione righe e permalink                        | ⛔                                                        | P1     |
| Copy path / raw / download file                    | 🟡 copy path; ⛔ raw e download                           | P1     |
| Blame                                              | ⛔ API `git.blame` pronta, UI no                          | **P0** |
| History del file                                   | ⛔ (c'è la history del repo)                              | **P0** |
| Edit / new / upload / delete / rename file         | ⛔                                                        | **P0** |
| Open in github.dev / Codespaces                    | ⛔                                                        | P3     |
| Code navigation (definition, symbols)              | ⛔                                                        | P3     |
| Permalink a una revisione (y)                      | ⛔                                                        | P2     |
| Line provenance ("why this line")                  | ⭐ `line-provenance.tsx`                                  | —      |
| Commit page                                        | ✅ `commit/$sha.tsx`                                      | —      |
| Compare                                            | 🟡 API `git.compare`, `/compare` è un redirect            | P1     |
| Branches page                                      | ⛔                                                        | **P0** |
| Tags page                                          | ⛔                                                        | P1     |
| Releases page                                      | ✅                                                        | —      |
| Activity / pulse                                   | ⛔                                                        | P2     |
| Contributors graph                                 | 🟡 lista contributori                                     | P2     |
| Network / forks graph                              | ⛔                                                        | P3     |

#### 2.5.3 Issues

| GitHub                                                             | cobalt                                                | Prio |
| ------------------------------------------------------------------ | ----------------------------------------------------- | ---- |
| Lista con filtri (label, assignee, type, milestone, project, sort) | 🟡 lista base (`repo-pages.tsx`)                      | P1   |
| Saved views / search within repo                                   | ⛔                                                    | P1   |
| Nuova issue, template, issue forms                                 | 🟡 creazione, ⛔ template/form                        | P1   |
| Issue page: body, commenti, timeline                               | ✅                                                    | —    |
| Label                                                              | 🟡 `labels.*`; picker in lettura, ⛔ editor           | P1   |
| Assignee                                                           | 🟡 visualizzati, ⛔ editor                            | P1   |
| Issue type                                                         | ⛔                                                    | P2   |
| Status (Backlog/In progress/Done)                                  | ⛔                                                    | P2   |
| Milestone                                                          | ⛔                                                    | P1   |
| Sub-issue e parent                                                 | ⛔                                                    | P2   |
| Dipendenze (blocked by / blocks)                                   | ⛔                                                    | P2   |
| Linked PR / development                                            | 🟡 riferimenti tra change e issue                     | —    |
| Projects field                                                     | ⛔                                                    | P2   |
| Pin issue                                                          | ⛔                                                    | P2   |
| Reactions                                                          | 🟡                                                    | P2   |
| Lock, transfer, duplicate, clone, delete                           | 🟡 close e update; ⛔ transfer/duplicate/clone/delete | P2   |
| Subscribe / mention                                                | 🟡 mention e notifiche; ⛔ subscribe                  | P1   |
| Artifacts (piani, HTML)                                            | ⭐ evidence su issue                                  | —    |
| Slash commands                                                     | ⛔                                                    | P3   |
| Attachments                                                        | ✅ uploads                                            | —    |
| Agent triage                                                       | ⭐ handoff e agent guide                              | —    |

#### 2.5.4 Pull requests → Changes

| GitHub                                      | cobalt                                                                               | Prio   |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ------ |
| Lista con filtri, draft, review requested   | ✅ `repo-changes.tsx`                                                                | —      |
| PR globale / inbox                          | 🟡 `/inbox` è un redirect; la coda è nel dashboard                                   | P1     |
| Creazione                                   | 🟡 API `changes.create` e `cb change create`, ⛔ form web                            | **P0** |
| Draft → ready for review                    | 🟡 API `changes.update`, ⛔ bottone web                                              | **P0** |
| Modifica titolo/descrizione, abandon, close | 🟡 API, ⛔ UI                                                                        | **P0** |
| Patch set / force-push handling             | ⭐ patch sets con review per patch set                                               | —      |
| Review: approve, changes requested, comment | 🟡 API `reviews.create`, ⛔ form di review nel web                                   | **P0** |
| Review threads e addressing                 | ⭐ thread "addressed" legati al patch set                                            | —      |
| Suggested changes                           | 🟡 i findings portano una suggested change applicabile; ⛔ suggerimenti dalle review | P1     |
| Commits tab                                 | 🟡 nella conversation                                                                | P2     |
| Checks tab                                  | ✅ checks e findings                                                                 | —      |
| Files changed: unified/split, commenti riga | ✅                                                                                   | —      |
| Review requests a persone/team              | ⛔ richiesta dal web; i reviewer sono solo mostrati                                  | P1     |
| CODEOWNERS                                  | ⛔                                                                                   | P1     |
| Merge box                                   | ✅ landability + policy                                                              | —      |
| Merge method per PR                         | 🔵 policy di repo (squash/rebase)                                                    | —      |
| Auto-merge                                  | ⛔                                                                                   | P1     |
| Merge queue                                 | ⛔                                                                                   | P1     |
| Update branch / rebase                      | 🟡 i child vengono rebasati al land; ⛔ "update branch" dal web                      | P2     |
| Resolve conflicts nel browser               | ⛔                                                                                   | P1     |
| Revert da UI                                | ⛔ revert; `changes.restore` riapre una change abbandonata                           | P2     |
| Stacked PR                                  | ✅ stack + `stacks.land`                                                             | —      |
| Review dismissal / re-request               | 🟡 dismissal, ⛔ re-request                                                          | P2     |
| Deployment previews                         | ⛔                                                                                   | P3     |
| Labels, milestone, projects, assignees      | 🟡 labels                                                                            | P1     |
| Linked issues, closing keywords             | 🟡 `issueRefs`                                                                       | —      |
| Reactions, subscribe, lock                  | 🟡 reactions; ⛔ subscribe e lock                                                    | P2     |
| Policy simulation / dry run                 | ⭐ `policy.simulate`                                                                 | —      |
| Agent review findings                       | ⭐ `findings.*`                                                                      | —      |

#### 2.5.5 Actions → Pipelines

| GitHub                                           | cobalt                                                                | Prio |
| ------------------------------------------------ | --------------------------------------------------------------------- | ---- |
| Workflows list                                   | ✅ Pipelines tab                                                      | —    |
| Workflow syntax (on, jobs, steps, matrix, needs) | ✅ `actions.ts`, `workflow.ts`                                        | —    |
| Manual dispatch                                  | 🟡 `pipelines.start`                                                  | P1   |
| Run page: jobs, steps, log live                  | ✅ `repo-runs.tsx`                                                    | —    |
| Rerun / cancel                                   | ✅                                                                    | —    |
| Step che aspetta una persona o un agente         | ⭐ `pipelines.resume` / `wait`                                        | —    |
| Annotations                                      | 🟡 findings                                                           | P2   |
| Artifacts                                        | ⛔ UI                                                                 | P1   |
| Cache                                            | ⛔                                                                    | P2   |
| Environments e approval gates                    | ⛔ deployments; `env.*` + confirmations coprono i secret per ambiente | P1   |
| Secrets / variables                              | 🟡 Secrets (env) cifrati; ⛔ variabili in chiaro distinte             | P1   |
| Self-hosted runners                              | ✅ Runners                                                            | —    |
| Runner groups                                    | ⛔                                                                    | P2   |
| Workflow templates / starter workflows           | ⛔                                                                    | P2   |
| Reusable workflows / composite actions           | 🟡 workflow runner                                                    | P2   |
| Concurrency, permissions, OIDC                   | 🟡                                                                    | P2   |
| Scheduled workflows                              | 🟡 triggers su file/evento; ⛔ schedule di pipeline                   | P2   |
| Usage metrics                                    | 🟡 insights                                                           | P2   |
| Package firewall                                 | ⛔                                                                    | P3   |

#### 2.5.6 Releases, packages, deployments

| GitHub                                            | cobalt                                                        | Prio |
| ------------------------------------------------- | ------------------------------------------------------------- | ---- |
| Releases list + detail                            | ✅ `repo-releases.tsx`                                        | —    |
| Create / edit / delete                            | 🟡 publish ✅, `releases.update` pronto, ⛔ edit/delete in UI | P1   |
| Assets e download                                 | ✅                                                            | —    |
| Draft / prerelease                                | 🟡 draft impliciti; ⛔ flag espliciti                         | P1   |
| Note automatiche dai commit/PR                    | ⛔                                                            | P1   |
| Immutable release + attestation                   | 🟡 provenance, ⛔ immutabilità                                | P2   |
| Tag pages                                         | ⛔                                                            | P1   |
| Packages (npm, container, maven, nuget, rubygems) | ⛔                                                            | P2   |
| Deployments / environments UI                     | ⛔ deployments; `env.*` copre solo i secrets                  | P2   |
| Pages                                             | ⛔                                                            | P3   |
| Git LFS                                           | ⛔                                                            | P2   |

#### 2.5.7 Projects, Wiki, Discussions

| GitHub                                      | cobalt                            | Prio |
| ------------------------------------------- | --------------------------------- | ---- |
| Projects: table, board, roadmap             | ⛔                                | P2   |
| Campi custom, viste, automazioni, insights  | ⛔                                | P2   |
| Wiki: pagine, sidebar, history, clone       | 🟡 solo toggle nelle impostazioni | P2   |
| Discussions: categorie, Q&A, poll, risposte | ⛔                                | P2   |
| Discussions announcements                   | ⛔                                | P3   |

#### 2.5.8 Security e supply chain

| GitHub                             | cobalt                    | Prio |
| ---------------------------------- | ------------------------- | ---- |
| Security overview                  | ⛔                        | P1   |
| Security advisories                | ⛔                        | P2   |
| Dependabot alerts / update PR      | ⛔                        | P1   |
| Dependency graph / SBOM            | 🟡 `provenance`, ⛔ graph | P2   |
| Code scanning / CodeQL / AI Scan   | ⛔                        | P2   |
| Secret scanning + push protection  | ⛔                        | P2   |
| Security campaigns                 | ⛔                        | P3   |
| Attestations / provenance          | ✅ `repos.provenance`     | —    |
| Signed commits                     | ⛔                        | P1   |
| Code quality (nuovo prodotto 2026) | ⛔                        | P2   |

#### 2.5.9 Insights

| GitHub                                | cobalt                               | Prio |
| ------------------------------------- | ------------------------------------ | ---- |
| Pulse                                 | ⛔                                   | P2   |
| Contributors                          | 🟡 lista + barre ranked in Insights  | P2   |
| Community standards                   | ⛔                                   | P2   |
| Traffic (cloni, visitatori, referrer) | ⛔                                   | P2   |
| Commits over time                     | ✅ trend settimanale                 | —    |
| Code frequency                        | ⛔                                   | P2   |
| Dependency graph                      | ⛔                                   | P2   |
| Network / forks                       | ⛔                                   | P3   |
| Actions usage                         | 🟡 conteggi nelle pipeline           | P2   |
| Downloads                             | ✅ trend 30 giorni + per piattaforma | —    |

#### 2.5.10 Impostazioni repository

| GitHub                  | Cosa fa                                                                                   | cobalt                                                                                            | Prio        |
| ----------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------- |
| General                 | Nome, descrizione, default branch, visibilità, features toggle, template, archive, delete | 🟡 descrizione, visibilità, transfer, delete; ⛔ rename, default branch, archive, features toggle | P1          |
| Access                  | Collaboratori, team, moderazione                                                          | 🟡 regole branch/path; ⛔ collaboratori e team                                                    | P1          |
| Branches                | Branch protection                                                                         | 🔵 Policies + Access rules                                                                        | —           |
| Tags                    | Regole tag                                                                                | 🟡 solo policy                                                                                    | P2          |
| Rulesets                | Regole multiple, bypass, push rules                                                       | 🟡 policy equivalente, ⛔ UI rulesets                                                             | P2          |
| Actions                 | Permessi, runner, secrets, variables, cache, artifacts                                    | 🟡 Secrets, Runners, Automations                                                                  | P1          |
| Webhooks                | Hook, delivery history, redelivery                                                        | 🟡 API completa, ⛔ UI                                                                            | **P0** (UI) |
| Environments            | Ambienti, reviewers, secrets                                                              | 🟡 API env, ⛔ pagina                                                                             | P1          |
| Deploy keys             | Chiavi di deploy                                                                          | ⛔                                                                                                | P1          |
| Secrets                 | Actions/Dependabot/Codespaces secrets                                                     | 🟡 env values                                                                                     | P1          |
| Pages                   | Sito statico                                                                              | ⛔                                                                                                | P3          |
| Security                | Code security, Dependabot, scanning                                                       | ⛔                                                                                                | P1          |
| Integrations / Apps     | GitHub App installate                                                                     | 🟡 integrations panel                                                                             | P2          |
| Notifications           | Email e watching del repo                                                                 | 🟡 preferenze globali                                                                             | P2          |
| Interactions            | Limiti temporanei                                                                         | ⛔                                                                                                | P3          |
| Autolinks               | Riferimenti esterni                                                                       | ⛔                                                                                                | P3          |
| Custom properties       | Metadati                                                                                  | ⛔                                                                                                | P3          |
| Mirrors / sync (nostro) | Specchi e import                                                                          | ⭐ Mirrors and sync                                                                               | —           |
| Contributions (nostro)  | Chi può contribuire, ordine, auto-land                                                    | ⭐ Contributions                                                                                  | —           |
| Automations (nostro)    | Trigger su file, agenti                                                                   | ⭐ Automations                                                                                    | —           |

### 2.6 Notifiche

| GitHub                                                                  | cobalt                                             | Prio |
| ----------------------------------------------------------------------- | -------------------------------------------------- | ---- |
| Inbox con filtri (assigned, mentioned, review requested, participating) | 🟡 box del dashboard (`?box=unread`) con categorie | P1   |
| Done / snooze / unsubscribe                                             | 🟡 read, ⛔ snooze e unsubscribe                   | P1   |
| Custom watch per tipo di evento                                         | ⛔                                                 | P1   |
| Email notifications                                                     | 🟡 digest settimanale, ⛔ per evento               | P1   |
| Notification preferences per org/repo                                   | 🟡 globali                                         | P2   |
| Saved filters                                                           | ⛔                                                 | P2   |

### 2.7 Ricerca e discovery

| GitHub                              | cobalt            | Prio   |
| ----------------------------------- | ----------------- | ------ |
| Code search                         | ⛔                | **P0** |
| Repository search con qualificatori | 🟡 `search.query` | P1     |
| Issue / PR search                   | 🟡 API            | P1     |
| People search                       | ✅ People         | —      |
| Commit search                       | ⛔                | P2     |
| Advanced search syntax              | 🟡 API            | P2     |
| Trending / topics / collections     | 🟡 Discover       | P2     |
| Search saved queries                | ⛔                | P3     |

### 2.8 Social

| GitHub                     | cobalt | Prio |
| -------------------------- | ------ | ---- |
| Star                       | ✅     | —    |
| Watch / subscribe          | ⛔     | P1   |
| Fork                       | ⛔     | P1   |
| Follow                     | ✅     | —    |
| Follower / following lists | ⛔     | P2   |
| Gists                      | ⛔     | P3   |
| Sponsors                   | ⛔     | P3   |
| Achievements / badges      | ⛔     | P3   |
| Profile README             | ⛔     | P3   |
| Stars page                 | ⛔     | P2   |

### 2.9 Ecosistema, API, estensioni

| GitHub                            | cobalt                                                          | Prio        |
| --------------------------------- | --------------------------------------------------------------- | ----------- |
| REST API                          | ✅ 220 operazioni, OpenAPI, SDK TS                              | —           |
| GraphQL API                       | ⛔                                                              | P2          |
| Webhooks in uscita + delivery log | 🟡 API completa, ⛔ UI                                          | **P0** (UI) |
| OAuth apps di terzi               | 🟡 provider login (GitHub/GitLab/Codeberg/Gitea), ⛔ app nostre | P2          |
| GitHub Apps                       | ⛔                                                              | P2          |
| Personal access tokens            | ✅ Tokens (agents)                                              | —           |
| CLI                               | ✅ `cb`                                                         | —           |
| MCP server                        | ⭐                                                              | —           |
| Agent skill                       | ⭐ `cb skill install`                                           | —           |
| GitHub Desktop / Mobile           | ⛔                                                              | P3          |
| Marketplace                       | ⛔                                                              | P3          |
| Imports da altri forge            | ⭐ GitHub, GitLab, Codeberg, Gitea                              | —           |
| Mirrors                           | ⭐                                                              | —           |
| Rate limits / idempotency         | ✅                                                              | —           |
| Docs del prodotto                 | ✅ Fumadocs + `/llms.txt`                                       | —           |

### 2.10 AI e agenti (GitHub 2026 vs noi)

| GitHub                                       | Cosa fa                              | cobalt                                                      | Prio |
| -------------------------------------------- | ------------------------------------ | ----------------------------------------------------------- | ---- |
| Copilot Chat / CLI                           | Assistente                           | 🟡 esterno (Claude, Codex, Cursor, Gemini, OpenCode)        | —    |
| Copilot coding agent                         | Assegna issue, apre PR               | ✅ handoff a orchestrator + agent guide                     | —    |
| Copilot app                                  | Dal issue al merge, inbox agenti     | 🟡 Inbox + dashboard, ⛔ app dedicata                       | P2   |
| Copilot code review (Lite/Balanced/Max)      | Review AI                            | 🟡 findings + pipeline di review; ⛔ form di review nel web | P1   |
| Copilot automations                          | Workflow agentici su evento/schedule | ✅ Automations + triggers                                   | —    |
| Copilot projects                             | Obiettivi cross-repo                 | ⛔                                                          | P2   |
| Copilot Spaces                               | Contesto condiviso                   | 🟡 `cb context`, MCP                                        | —    |
| Copilot Fusion / model routing               | Scelta modello                       | ⭐ il client sceglie il modello                             | —    |
| Agenti di terze parti in un'unica superficie | App Copilot, projects, automations   | 🟡 handoff a T3 Code e boat                                 | P1   |
| Push protection AI / AI Scan                 | Sicurezza generata da agenti         | ⛔                                                          | P2   |
| Policy per agenti                            | Limiti e approvazioni                | ⭐ policy engine, proposals, dry-run                        | —    |

### 2.11 Enterprise

| GitHub                   | cobalt                | Prio |
| ------------------------ | --------------------- | ---- |
| SAML SSO / OIDC          | ⛔                    | P2   |
| SCIM provisioning        | ⛔                    | P2   |
| Enterprise managed users | ⛔                    | P3   |
| Audit log + streaming    | 🟡 audit org          | P2   |
| Custom roles             | 🟡 owner/admin/member | P2   |
| Org-wide rulesets        | 🟡 org policies       | P2   |
| IP allow list            | ⛔                    | P3   |
| Compliance reports       | ⛔                    | P3   |

---

## 3. Cosa abbiamo in più di GitHub

Da non perdere mentre si insegue la parità — sono i motivi per cui il prodotto esiste.

1. **Patch set** come unità di review: ogni push apre un patch set, le approvazioni valgono sul patch set, i thread "addressed" si chiudono da soli. GitHub ha le review "stale" e basta.
2. **Policy engine** con regole, eccezioni, proposte degli agenti, simulazione e built-in: più espressivo delle branch protection, e spiegabile.
3. **Landability**: un solo oggetto che dice perché una change non può entrare (CI, approvazioni, findings, policy).
4. **Step di pipeline che aspettano una persona o un agente** (`resume`, `wait`): GitHub non ha un primitivo per "pausa con handoff".
5. **Handoff** a orchestrator (T3 Code, boat) e `agent guide` per una change.
6. **`cb context`**: una chiamata con tutto ciò che serve a un agente, senza valori di segreti.
7. **MCP server + skill + llms.txt**: l'agente scopre il forge da solo.
8. **Line provenance**: perché quella riga è lì.
9. **Evidence** su issue e change (piani, artefatti) — GitHub li chiama "artifacts" dal 2026.
10. **Mirrors + import/adopt** da GitHub, GitLab, Codeberg, Gitea, con provenienza privata per design.
11. **Contributions settings**: chi può contribuire, in che ordine, se una change può entrare da sola.
12. **La dashboard come coda di approvazioni**, non solo notifiche: dice cosa aspetta te, non cosa è successo.

---

## 4. Gap list priorizzata

### P0 — senza questi non è un forge completo (≈8-10 settimane)

| #   | Gap                             | Cosa serve                                                                                                           | Dove                                                          |
| --- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1   | Ciclo di vita della change      | form "New change", edit titolo/descrizione, ready, approve / request changes, abandon, close (API e CLI già ci sono) | `repo-changes.tsx`, `changes.create/update`, `reviews.create` |
| 2   | Ref browsing                    | `git.refs` (branches + tags + default), branch/tag switcher nel code tab, pagine `/branches` e `/tags`               | `packages/api/src/ops/git.ts`, `repo-code-browser.tsx`        |
| 3   | File editing                    | create, edit, upload, delete, rename con commit diretto o branch + change; markdown editor                           | nuova route `/$handle/$repo/edit/$path`                       |
| 4   | Blame e history per file        | UI su `git.blame`; lista commit filtrata per path                                                                    | `repo-code-browser.tsx`, nuovo `file-history.tsx`             |
| 5   | Ricerca globale                 | pagina `/search` con tab code/repo/issue/PR/people e qualificatori                                                   | `routes/search.tsx`, `search.query`                           |
| 6   | Watch e fork                    | `watch` (subscribe + notifiche), `fork` con upstream; pagine `/watchers` e `/forks`                                  | API + `repo-shell.tsx`                                        |
| 7   | 2FA, passkey, SSH/GPG, sessioni | enroll TOTP/passkey, chiavi SSH e GPG, lista sessioni, security log                                                  | `convex/auth.ts`, `settings/$section.tsx`                     |
| 8   | Webhooks UI                     | CRUD, delivery log, redelivery, ping (API già pronta)                                                                | `repo-settings.tsx`                                           |
| 9   | Issue essentials                | milestone, template/forms, filtri e sort veri, editor label/assignee                                                 | `repo-pages.tsx`, `issues.ts`                                 |
| 10  | Raw/download file + permalink   | endpoint raw già c'è, aggiungere download e selezione righe                                                          | `repo-code-browser.tsx`                                       |
| 11  | Email per evento                | notifiche email oltre il digest                                                                                      | `convex/mail.ts`, `notifications.ts`                          |

### P1 — parità percepita da un team (≈10-12 settimane)

| #   | Gap                           | Cosa serve                                                      |
| --- | ----------------------------- | --------------------------------------------------------------- |
| 12  | Auto-merge e merge queue      | coda per branch, requeue su failure, auto-merge quando landable |
| 13  | CODEOWNERS                    | parsing, review obbligatoria, owner suggeriti                   |
| 14  | Conflict editor               | merge conflict nel browser, commit di risoluzione               |
| 15  | Release complete              | draft/prerelease espliciti, note automatiche, edit, tag page    |
| 16  | Environments UI               | ambienti, reviewer, approval, secrets per ambiente              |
| 17  | Artifacts e cache             | upload/download artifact, cache key, retention                  |
| 18  | Dispatch e trigger manuali    | UI "Run workflow" con input                                     |
| 19  | Org teams UI                  | CRUD team, nesting, repo access, maintainer                     |
| 20  | Outside collaborators e ruoli | inviti esterni, ruoli per repo, ruoli org                       |
| 21  | Secrets/variables org         | scope org, inheritance                                          |
| 22  | Sicurezza org                 | richiesta 2FA, code security policy                             |
| 23  | Notifiche complete            | filtri, done, snooze, unsubscribe, watch per tipo               |
| 24  | Issue avanzate                | sub-issue, dipendenze, tipi, status, pin, transfer/duplicate    |
| 25  | Review complete               | re-request, dismiss con commento, suggested changes applicabili |
| 26  | Commit firmati                | verifica GPG/SSH, badge                                         |
| 27  | Security tab base             | Dependabot alerts, secret scanning, advisories                  |
| 28  | Account                       | email multiple, commit email, cambio handle, sessioni           |
| 29  | Branches/tags rules UI        | regole per pattern, bypass, push rules                          |

### P2 — parità di lungo periodo (≈12-16 settimane)

| #   | Gap                                                                  |
| --- | -------------------------------------------------------------------- |
| 30  | Projects (table, board, roadmap, campi, viste, automazioni)          |
| 31  | Discussions (categorie, Q&A, poll)                                   |
| 32  | Wiki (pagine, history, sidebar)                                      |
| 33  | Packages (registry)                                                  |
| 34  | Insights (pulse, traffic, community, network, code frequency, forks) |
| 35  | Stars page, followers/following list, profile README, pinned         |
| 36  | Org dashboard, org README, custom properties, org rulesets           |
| 37  | GraphQL API                                                          |
| 38  | OAuth apps e GitHub Apps nostri                                      |
| 39  | Gists, Sponsors, achievements                                        |
| 40  | Pages, Codespaces, Marketplace                                       |
| 41  | SSO/SAML, SCIM, audit streaming                                      |

### P3 — opzionale o fuori perimetro

GitHub Desktop, Mobile, Copilot marketplace, code quality commerciale, compliance reports, IP allow list, EMU.

---

## 5. Roadmap consigliata

**Fase 1 — "si può lavorare solo sul web" (P0).**
Ciclo di vita della change (apri, rivedi, approva, chiudi) → ref browsing → file editing → blame/history → search → watch/fork. Oggi senza CLI non si può nemmeno aprire una change: è il primo buco. In parallelo: 2FA/SSH, webhooks UI, milestone e template.

**Fase 2 — "un team ci migra" (P1).**
Auto-merge + merge queue + CODEOWNERS + conflict editor chiudono il ciclo PR. Environments, artifacts, dispatch chiudono Actions. Teams, outside collaborators, secrets org chiudono l'organizzazione. Notifiche complete chiudono il ritorno quotidiano.

**Fase 3 — "stessa superficie" (P2).**
Projects, Discussions, Wiki, Packages, Insights, profilo sociale, GraphQL e Apps.

**Fase 4 — "enterprise" (P3).**
SSO, SCIM, Pages, Codespaces, Marketplace.

Regola: **costruire sopra l'API che c'è**. 220 operazioni e 88 tabelle coprono già molto più di quanto la UI mostri: blame, compare, raw, webhooks, env, teams, tokens, findings, la maggior parte degli insights. Il collo di bottiglia è UI, non backend.

---

## 6. Cosa non copiare

- **Merge commit come default**: il nostro modello patch set + rebase è più pulito per agenti e stack.
- **Branch protection come unico modello**: tenere policy engine con simulazione e proposte; aggiungere solo la UI "rulesets" per chi arriva da GitHub.
- **Notifiche come flusso infinito**: l'inbox a coda di approvazioni è meglio; aggiungere filtri senza perdere il "what needs me".
- **Sponsors, achievements, marketplace**: non servono al posizionamento agent-native.
- **Copilot come bundle di modelli**: noi siamo agnostici (Claude, Codex, Cursor, Gemini, OpenCode). Non costruire un router di modelli.

---

## Appendice A — Inventario route cobalt

`/` · `/dashboard` · `/discover` · `/inbox` · `/new` · `/compare` (redirect) · `/status` · `/pricing` · `/privacy` · `/terms` · `/design` · `/docs/*` · `/sign-in` · `/sign-up` · `/check-email` · `/forgot-password` · `/reset-password` · `/welcome` · `/$handle` (overview, repositories, activity) · `/$handle/$repo/{code,issues,changes,pipelines,releases,insights,settings}` · `/$handle/$repo/commit/$sha` · `/$handle/$repo/issues/$n` · `/$handle/$repo/changes/$n` · `/$handle/$repo/releases/download/$tag/$asset` · `/organizations/new` · `/organizations/join` · `/organizations/$handle` · `/organizations/$handle/{general,members,plan,policies,audit}` · `/settings/{profile,accounts,integrations,agents,runners,privacy,downloads,notifications,plan}` · `/llms.txt` · `/llms-full.txt` · `/mcp` · `/install.sh` · `/install.ps1` · `/uploads/$id` · `/api/v1/*` · `/$handle/{$repo}.git/*` · `/hooks/$provider`.

## Appendice B — Inventario API (220 operazioni, 229 `operationId` nell'OpenAPI)

`access_rules` · `accounts` · `api` · `auth` · `authorizations` · `change_comments` · `changes` · `checks` · `comments` · `confirmations` · `dashboard` · `env` · `events` · `evidence` · `findings` · `follows` · `git` · `github` · `handoffs` · `imports` · `inbox` · `integrations` · `invitations` · `issue_evidence` · `issues` · `labels` · `links` · `members` · `mirrors` · `notifications` · `operations` · `patch_sets` · `people` · `pipelines` · `policy` · `preferences` · `providers` · `releases` · `repos` · `reviews` · `runners` · `search` · `stacks` · `stars` · `status` · `sync` · `teams` · `tokens` · `triggers` · `uploads` · `webhooks`.

## Appendice C — CLI `cb`

`repo` · `import` · `change` · `issue` · `env` · `policy` · `mirror` · `pipeline` · `runner` · `handoff` · `context` · `config` · `account` · `commands` · `skill` · `mcp` · `auth` · `upgrade` · `completion`.

Tool MCP (21): `list_accounts` · `get_context` · `list_changes` · `get_change` · `create_change` · `get_timeline` · `get_presence` · `write_change_guide` · `land_change` · `check_policy` · `list_issues` · `create_issue` · `close_issue` · `list_env` · `list_env_confirmations` · `list_mirrors` · `sync_mirror` · `import_repository` · `hand_off` · `search_operations` · `call_operation`. Risorse: `cb://skill`, `cb://commands`.

## Appendice D — API pronta, UI assente (quick win di wiring)

Queste operazioni esistono e sono testate ma nessuna schermata le chiama. Sono i punti dove la parità si compra con poche righe di UI, non con backend nuovo.

| Operazione                         | Cosa abiliterebbe                                                |
| ---------------------------------- | ---------------------------------------------------------------- |
| `changes.create`                   | form "New change" (serve un branch)                              |
| `changes.update`                   | edit titolo/descrizione, ready, abandon, close                   |
| `reviews.create`                   | form di review: approve / request changes / comment              |
| `findings.create`, `findings.list` | review findings creati dall'utente o da un agente                |
| `checks.list`, `checks.report`     | checks esterni e stato nel merge box                             |
| `policy.get`, `policy.simulate`    | pagina regole e "try a change" già presenti, ma senza questi due |
| `git.blame`                        | vista blame                                                      |
| `git.compare`                      | pagina compare                                                   |
| `git.raw`                          | download e raw file                                              |
| `search.query`                     | ricerca globale                                                  |
| `repos.context`, `repos.number`    | contesto repo e numerazione unificata                            |
| `webhooks.*`                       | pagina webhooks + delivery log                                   |
| `teams.*`                          | pagina team dell'organizzazione                                  |
| `labels.*` (write)                 | editor label sulle issue                                         |
| `releases.update`                  | modifica release                                                 |
| `tokens.create`                    | creazione token dal web                                          |

Controlli oggi finti o non persistiti, da chiudere o rimuovere:

- **Fork** nell'header: solo gate di sign-in, nessuna operazione.
- **Mirrors**: lo switch "Leaving a host" è stato React; i flag `carries` sono hardcoded `false`.
- **Integrazioni repo**: i form per gruppo (review, runners, environments, secrets, planning) non vengono salvati.
- **Privacy**: "Export everything" e "Delete account" non hanno handler (funzionano da Plan and data).
- **Dashboard**: "Reconnect" punta a `dana/gitfs` fisso.
- **Contact sales**: submit finto.
- **Download target**: override in `localStorage`, non sul profilo.
- **`/inbox`**: redirect a `/dashboard?box=unread`.
- **Code tab**: label `main` fissa e ref sempre default.
