# cobalt — cosa costruire, cosa unire, cosa non fare

**Data:** 2 dicembre 2026
**Premessa:** la parità con GitHub non è l'obiettivo. L'obiettivo è un forge agent-native in cui persone e agenti lavorano la stessa coda, l'open source resta possibile e la fiducia nel codice è un output del forge, non una speranza. Questo documento decide cosa tenere di GitHub, cosa semplificare e cosa lasciare fuori. Sostituisce, come guida di prodotto, la lista di gap in [github.md](./github.md).

---

## 1. Tesi

1. **Una schermata per domanda, non una per funzione.** Le domande sono quattro: _cosa devo fare?_ (Work), _com'è fatto questo codice?_ (Code), _questa change può entrare?_ (Trust), _chi può fare cosa?_ (Settings).
2. **L'agente è un utente, non una feature.** Tutto passa da API e MCP; la UI mostra quello che l'agente ha fatto, non lo simula.
3. **Meglio un oggetto ricco che cinque oggetti poveri.** Patch set + landability + policy valgono più di merge queue + CODEOWNERS + branch protection copiati.
4. **Niente secondi sistemi di verità.** No wiki, no project tracker, no registry.
5. **Se un controllo non fa niente, si toglie.**
6. **Il fork è il ponte con l'esterno.** Senza fork non c'è open source, e senza open source il forge vale solo per chi ha già un invito.
7. **La fiducia è un output.** Test, verifiche formali, scan e provenienza non sono un reparto a parte: sono ciò che rende una change landable. È il vantaggio più difendibile nell'era degli agenti che scrivono codice.

---

## 2. Budget schermate

| Area                 |  Oggi |    Dopo | Come                                                                                              |
| -------------------- | ----: | ------: | ------------------------------------------------------------------------------------------------- |
| Coda e liste globali |     3 |       1 | Dashboard + Inbox + liste globali → **Work**                                                      |
| Profilo              | 3 tab |   2 tab | Repositories dentro Overview; achievements e `profile.md` nell'Overview                           |
| Repository           | 7 tab |   6 tab | Insights → Activity sheet; Trust → sheet                                                          |
| Dettaglio change     | 4 tab |   3 tab | Timeline dentro Overview; Trust card dentro Overview                                              |
| Impostazioni account |     9 |       7 | Privacy+Notifications → Preferences; Linked+Integrations → Connections; Downloads → Profile       |
| Impostazioni repo    |     9 |       6 | Access+Policies → Rules; Contributions+Automations → Workflow; Mirrors+Integrations → Connections |
| Organizzazione       |     5 |       5 | Members+Teams → People & teams; Plan → Billing                                                    |
| Fork                 |     — |       2 | Dialog Fork + sheet Forks                                                                         |
| Trust                |     — |       1 | Sheet per repo: alerts, quality, dependencies, provenance                                         |
| Totale prodotto      |   ~55 | **~45** |                                                                                                   |

Le schermate di supporto (pricing, status, docs, legali, auth) restano, ma non sono prodotto.

---

## 3. Mappa finale

```
/                          Home pubblica
/work                      Work: needs you + cross-repo + notifiche
/discover                  Repo e persone
/search                    Risultati: code, repo, issue, change, persone
/new                       Crea o importa

/$handle                   Profilo: Overview · Activity (bio, profile.md, achievements, repo)
/$handle/$repo             Repository (dialog Fork, sheet Forks, sheet Trust)
  code                     Code + refs sheet + blame + edit
  changes                  Changes (list + detail, Trust card)
  issues                   Issues (list + detail)
  pipelines                Pipelines (list + run)
  releases                 Releases & tags
  settings                 General · Rules · Workflow · Connections · Secrets · Runners

/settings                  Account
  profile                  Profilo + email + handle + profile.md + download target
  connections              Linked accounts + integrazioni
  agents                   Machines, token, applicazioni OAuth
  runners                  Runner personali
  preferences              Privacy + notifiche
  security                 Password, 2FA, passkey, SSH, sessioni
  plan                     Piano, usage, export, delete

/organizations/$handle     Pagina pubblica (repo + people/teams)
  general | people | rules | billing | audit

/sign-in · /sign-up · /reset · /welcome
/pricing · /status · /docs · /privacy · /terms
```

### Cosa si unisce

| Da                                            | A                     | Regola                                                    |
| --------------------------------------------- | --------------------- | --------------------------------------------------------- |
| Dashboard + Inbox + liste globali + notifiche | **Work**              | Una coda: “needs you” in alto, “everything” sotto         |
| Insights tab                                  | **Activity sheet**    | Quattro grafici non meritano una tab                      |
| Compare page                                  | **Refs sheet**        | “Confronta” è un’azione del branch switcher               |
| Blame + line provenance                       | **Pannello riga**     | Chi, quando, in che change, con quale modello             |
| Releases + Tags                               | **Releases & tags**   | Un elenco con filtro canale e tab tag                     |
| Privacy + Notifications + Downloads           | **Preferences**       | Sono preferenze                                           |
| Linked accounts + Integrations                | **Connections**       | Identità e servizi                                        |
| Access + Policies                             | **Rules**             | Chi legge cosa e cosa serve per entrare                   |
| Contributions + Automations                   | **Workflow**          | Chi contribuisce, in che ordine, cosa succede agli eventi |
| Mirrors + Integrations                        | **Connections**       | Tutto ciò che è fuori dal repo                            |
| Security + quality + dependencies             | **Trust sheet**       | Un solo posto per “posso fidarmi?”                        |
| Members + Teams                               | **People & teams**    | Una lista, due viste                                      |
| Summary + Timeline                            | **Overview** (change) | La timeline è il racconto                                 |
| Commits tab                                   | **Overview**          | I commit sono nel patch set                               |

---

## 4. Decisioni per area

Legenda: **Adotta**, **Adatta**, **Unisci**, **Rimanda**, **Non fare**.

### 4.1 Code

| Area                                    | Decisione    | Come                                                                                                                                                |
| --------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch/tag switcher, branches, tags     | **Adotta**   | Un **Refs sheet**: branch, tag, default, confronta                                                                                                  |
| File edit / new / delete                | **Adotta**   | Editor minimale, commit diretto o branch + change; upload/rename dopo                                                                               |
| Blame                                   | **Adatta**   | Non una pagina: si fonde con “why this line” in un pannello riga                                                                                    |
| History per file                        | **Adotta**   | Filtro path sulla history                                                                                                                           |
| Raw / download / permalink              | **Adotta**   | Chiude il “devo clonare”                                                                                                                            |
| Compare                                 | **Unisci**   | Dentro Refs sheet                                                                                                                                   |
| Topics                                  | **Adotta**   | Metadati per Discover; niente social preview                                                                                                        |
| README/LICENSE/community files          | **Adotta**   | Già ci sono                                                                                                                                         |
| Markdown, immagini                      | **Adotta**   | Già ci sono                                                                                                                                         |
| PDF, notebook, CSV, STL                 | **Rimanda**  | Solo se richiesto                                                                                                                                   |
| Code navigation, github.dev, Codespaces | **Non fare** | Il browser non è un IDE                                                                                                                             |
| Network graph, forks graph              | **Non fare** | Lista fork, non grafo                                                                                                                               |
| Git LFS                                 | **Rimanda**  | Serve il batch API LFS, storage separato e contabilità banda. Oggi release assets e uploads coprono i binari; si riapre quando un cliente lo chiede |

### 4.2 Issues

| Area                               | Decisione    | Come                                                               |
| ---------------------------------- | ------------ | ------------------------------------------------------------------ |
| Lista, filtri, sort, paginazione   | **Adotta**   | Label, assignee, milestone, stato                                  |
| Label e assignee editor            | **Adotta**   | Oggi in sola lettura                                               |
| Tag personalizzati                 | **Adotta**   | Label con colore e descrizione, filtrabili; niente campi tipizzati |
| Milestone                          | **Adotta**   | Una vista, progresso                                               |
| Template e issue forms             | **Adatta**   | Template markdown; niente form builder                             |
| Close reason                       | **Adotta**   | completed / not planned                                            |
| Sub-issue                          | **Adotta**   | Un livello: parent + figli, progresso nel parent                   |
| Reactions                          | **Adotta**   | Set fisso, su issue, change e commenti                             |
| Lock conversazione                 | **Adotta**   | Owner/admin blocca nuovi commenti, con motivo                      |
| Dipendenze blocked-by/blocks       | **Rimanda**  | Solo se serve davvero                                              |
| Issue types, status, custom fields | **Non fare** | È project management travestito                                    |
| Projects field, pin                | **Non fare** | Con Projects fuori, non hanno senso                                |
| Slash commands, saved replies      | **Non fare** | L’agente scrive markdown                                           |

### 4.3 Changes (Pull requests)

| Area                                          | Decisione    | Come                                                                                                                      |
| --------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Ciclo di vita nel web                         | **Adotta**   | Creare, editare, ready, approve/request changes, abandon, close                                                           |
| Review form                                   | **Adotta**   | Approve / request changes / comment, con suggested change                                                                 |
| Review requests a persone e team              | **Adotta**   | Picker semplice                                                                                                           |
| CODEOWNERS                                    | **Adotta**   | Si legge `.github/CODEOWNERS`, `CODEOWNERS`, `docs/CODEOWNERS`; la policy `path_owners` resta come strato aggiuntivo      |
| Auto-merge                                    | **Adotta**   | Quando landable                                                                                                           |
| Merge queue                                   | **Adotta**   | Coda per branch, requeue, con la nostra landability                                                                       |
| Conflict editor                               | **Adotta**   | Risoluzione nel browser                                                                                                   |
| Revert                                        | **Adotta**   | Un click, apre una change                                                                                                 |
| Auto-delete branch al land                    | **Adotta**   | Setting in Workflow; mai per i branch dei fork                                                                            |
| Reactions, lock                               | **Adotta**   | Come sulle issue                                                                                                          |
| Patch set, stacks, findings, policy, evidence | **Adotta**   | Sono il vantaggio                                                                                                         |
| Merge method per PR                           | **Non fare** | Resta policy di repo (merge commit / squash / rebase). Non c’entra con l’auto-delete del branch, che è un setting a parte |
| Deployment previews                           | **Rimanda**  | Solo con ambienti veri                                                                                                    |
| Commits tab separata                          | **Unisci**   | Dentro Overview                                                                                                           |

### 4.4 Pipelines

| Area                                         | Decisione    | Come                                                |
| -------------------------------------------- | ------------ | --------------------------------------------------- |
| Workflow, run, job, step, log                | **Adotta**   | Già ci sono                                         |
| Dispatch manuale                             | **Adotta**   | Con input                                           |
| Artifacts                                    | **Adotta**   | Upload/download, retention breve                    |
| Environments e approval                      | **Adotta**   | Reviewer + secret per ambiente                      |
| Step che aspetta persona o agente            | **Adotta**   | È il nostro primitivo                               |
| Check di qualità come output                 | **Adotta**   | Lint, typecheck, test, coverage alimentano il Trust |
| Cache                                        | **Non fare** | I runner possono cachettare fuori                   |
| Runner groups, reusable workflows, templates | **Non fare** | Organizzazione piatta                               |
| Package firewall                             | **Non fare** | Nessun registry                                     |
| Annotations                                  | **Unisci**   | Nei findings                                        |

### 4.5 Releases

| Area                           | Decisione    | Come                                        |
| ------------------------------ | ------------ | ------------------------------------------- |
| Lista, asset, download, canali | **Adotta**   | Già ci sono e sono forti                    |
| Edit / delete                  | **Adotta**   | API pronta                                  |
| Note automatiche dai commit    | **Adotta**   | Generate dai change landati                 |
| Draft / prerelease             | **Adotta**   | Flag espliciti                              |
| Tags                           | **Unisci**   | Nella stessa schermata                      |
| Immutable release              | **Adotta**   | Toggle economico e coerente con provenance  |
| Attestation UI                 | **Non fare** | La provenance basta                         |
| Packages (registry)            | **Non fare** | Releases + install commands coprono il caso |

### 4.6 Trust (sicurezza e qualità)

| Area GitHub                       | Decisione    | Come                                                                                            |
| --------------------------------- | ------------ | ----------------------------------------------------------------------------------------------- |
| Secret scanning                   | **Adotta**   | Regole su push e diff; mostra file e riga, mai il valore                                        |
| Push protection                   | **Adotta**   | Blocca il push; override motivato e tracciato                                                   |
| AI security review                | **Adotta**   | Reviewer agent sulle change, findings normalizzati                                              |
| Code quality                      | **Adotta**   | Lint, typecheck, test, coverage come check; soglie in policy                                    |
| Verifica formale                  | **Adatta**   | Evidence di proof (TLA+, Dafny, Lean, Kani) come check; nessun verifier nostro                  |
| Dependency advisories             | **Adotta**   | OSV dal lockfile, lista per repo, gravità e fix disponibile                                     |
| Dependency updates                | **Adatta**   | Un click o un agente apre una change; niente file di config, niente auto-merge se non in policy |
| Signed commits                    | **Adatta**   | Verifica SSH; GPG dopo                                                                          |
| Provenance                        | **Adotta**   | Già nostro                                                                                      |
| Trust sheet                       | **Adotta**   | Alerts, quality, dependencies, provenance                                                       |
| CodeQL / AI Scan proprietari      | **Non fare** | Scanner pluggable e agenti, non un motore nostro                                                |
| Security campaigns, SBOM prodotto | **Non fare** | Fuori scala                                                                                     |
| Security advisories pubbliche     | **Rimanda**  | Solo se cresce il lato OSS                                                                      |

### 4.7 Organizzazione

| Area                                             | Decisione    | Come                                              |
| ------------------------------------------------ | ------------ | ------------------------------------------------- |
| Members, inviti, ruoli                           | **Adotta**   | Già ci sono                                       |
| Teams                                            | **Adotta**   | Piatti: membri + repo, niente nesting             |
| Outside collaborators                            | **Adotta**   | Invito per repo                                   |
| People & teams                                   | **Unisci**   | Una schermata                                     |
| Org rules                                        | **Adotta**   | Policy org, con UI                                |
| Billing                                          | **Adatta**   | Checkout + link al portale; niente fatture in-app |
| Audit log                                        | **Adotta**   | Già c’è                                           |
| Verified domains, custom properties, GitHub Apps | **Non fare** | Nessun caso d’uso                                 |
| Org dashboard, org README                        | **Rimanda**  | La pagina pubblica basta                          |

### 4.8 Globale, social, ecosistema

| Area                                 | Decisione    | Come                                                   |
| ------------------------------------ | ------------ | ------------------------------------------------------ |
| Work queue                           | **Unisci**   | Dashboard + inbox + liste + notifiche                  |
| Ricerca entità                       | **Adotta**   | `/search`; la palette cerca le stesse entità           |
| Code search globale                  | **Adotta**   | Indice su tutti i repo leggibili; vedi 4.10            |
| Discover                             | **Adotta**   | Già c’è                                                |
| Star, follow                         | **Adotta**   | Già ci sono                                            |
| Watch                                | **Adatta**   | Tre livelli: tutto, partecipazione, niente             |
| Fork                                 | **Adotta**   | Fork completo, change cross-repo, sync; vedi 4.9       |
| Achievements                         | **Adotta**   | Set curato e verificabile, non gamification; vedi 4.11 |
| Profilo come codice                  | **Adotta**   | `profile.md` con limiti; vedi 4.11                     |
| Gists, Sponsors                      | **Non fare** | Non servono al posizionamento                          |
| Followers/following list, stars page | **Rimanda**  | Contatori e follow bastano                             |
| Projects, Wiki, Discussions          | **Non fare** | Secondi sistemi di verità                              |
| Webhooks UI                          | **Adotta**   | API pronta                                             |
| OAuth apps nostre                    | **Adotta**   | Servono alle integrazioni                              |
| GraphQL, GitHub Apps, Marketplace    | **Non fare** | REST + SDK + MCP bastano                               |
| Desktop / Mobile                     | **Rimanda**  | Non adesso; CLI, web e MCP                             |
| Copilot clone                        | **Non fare** | Agenti esterni, modello scelto dal client              |

### 4.9 Fork — come funziona

Il fork non è un “mirror con un altro nome”. È un repository completo, con un upstream interno, che permette a chi non ha write access di proporre una change.

| Aspetto                        | Decisione                                                                                                                     |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Cosa si copia                  | Tutti i branch e i tag, non solo il default. Storia completa.                                                                 |
| Dove vive                      | Nell’account della persona o dell’organizzazione, con le sue regole di piano e storage.                                       |
| Chi può forkare                | Chi può leggere il repo. Un repo privato si forka solo privato; un repo pubblico si forka pubblico o privato.                 |
| Change cross-repo              | La change vive nell’upstream, `head` nel fork e `base` nell’upstream. Review, policy e landability sono quelle dell’upstream. |
| Permessi                       | Il fork è dell’owner del fork; l’upstream non può cancellarlo. L’upstream può rifiutare change da fork con una policy.        |
| Check e secret                 | Check nel contesto dell’upstream senza secret. Approvazione manuale per il contributor di prima volta, accesa di default.     |
| Sync                           | “Sync fork” e `cb repo sync`; detach per renderlo indipendente.                                                               |
| Upstream spostato o cancellato | I redirect seguono il rename; alla cancellazione il fork resta e l’upstream diventa null.                                     |
| Cosa non facciamo              | Niente network graph: lista fork e contatore.                                                                                 |

Schermate: dialog **Fork** (owner, nome, visibilità) e sheet **Forks** (lista + sync). La change dal fork usa Changes, con un chip “from owner/repo”.

Effort: alto. Servono `forkedFrom` e `networkRoot` nel modello repo, `headRepoId` distinto dal repo base, lettura e indicizzazione del fork, approvazione first-time.

### 4.10 Ricerca globale nel codice — come funziona

| Aspetto           | Decisione                                                                        |
| ----------------- | -------------------------------------------------------------------------------- |
| Cosa si indicizza | File testuali sotto 1 MB, path, nomi di simboli, contenuto tokenizzato           |
| Quando            | Al push, in background; backfill; reindex su richiesta                           |
| Permessi          | Filtro in query: repo leggibili, access rules su branch e path, privati          |
| Sintassi          | Testo libero, `repo:`, `org:`, `path:`, `lang:`, `branch:`, frasi tra virgolette |
| Risultati         | File, riga e anteprima, raggruppati per repo; click sul blob giusto              |
| Ranking           | Path e nome file, poi match esatti, poi token, poi recency                       |
| Fase 1            | Token e path, una riga per file nell’indice full-text                            |
| Fase 2            | Frase esatta e substring (trigram)                                               |
| Fase 3            | Regex, su un repo o con limiti                                                   |
| UI                | Tab Code in `/search`; palette; scorciatoia “in this repo”                       |

Effort: alto. `fileIndex` (repo, path, ref, token, size), worker sul push, filtro ACL in query.

### 4.11 Profilo come codice, achievements

Il profilo non si configura a click: si scrive. Un file, con limiti, versionato come il resto.

**`profile.md`** — frontmatter + markdown, modificabile da web, CLI (`cb profile edit`) o API. Il file è la fonte di verità; la UI è un editor.

```yaml
---
name: Ines
bio: Maintainer, distributed systems
status: Reviewing changes until Friday
links:
  - label: Site
    url: https://ines.dev
pinned: [cobalt/cli, dana/gitfs]
show_achievements: true
---
Markdown body, sanitized.
```

Limiti: 16 KB, massimo 6 pinned e 10 link, markdown sanitizzato, niente HTML o JS, immagini solo da upload o host allowlist.

**Achievements** — set piccolo, calcolato dai fatti, non personalizzabile:

| Badge          | Come si ottiene                               |
| -------------- | --------------------------------------------- |
| First land     | Prima change landata                          |
| Stack builder  | Una stack di 3+ landata                       |
| Reviewer       | 10 review con commenti                        |
| Maintainer     | 10 change landate su un repo di cui sei owner |
| Verified       | Commit firmati verificati                     |
| Agent-assisted | Change con provenienza agente dichiarata      |
| Secret hunter  | Un secret trovato e rimosso                   |
| Fork bridge    | Una change dal tuo fork landata upstream      |

Niente punti, livelli o classifiche. Si possono nascondere, non inventare.

### 4.12 Trust — come funziona

- **Sulla change**: una Trust card nell’Overview con checks, findings, test, coverage, verifica formale, secret scan, delta dipendenze, provenienza.
- **Nel repo**: una sheet Trust con quattro liste: Alerts, Quality, Dependencies, Provenance.
- **Nella policy**: `trust.require` può chiedere test verdi, coverage minima, proof presente, nessun finding alto, nessun secret, nessuna dipendenza vulnerabile.
- **Nella Work queue**: gli alert che ti riguardano compaiono come lavoro, non in una pagina a parte.
- **Scanner**: pluggable. Output normalizzato in findings con file, riga, severità e fix suggerito. Gli agenti sono reviewer come gli altri, con receipts.
- **Dipendenze**: lista di outdated e vulnerabili, “Update” apre una change; la policy decide se può entrare da sola.

---

## 5. Cosa costruire

### Release 1 — “Work” (P0)

Obiettivo: dal web si apre, si rivede e si chiude una change senza clonare.

| #   | Cosa                                                                               | Schermata           | API                                                                              |
| --- | ---------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------- |
| 1   | Work queue: needs you, across repos, notifiche, filtri                             | `/work`             | `inbox.list`, `notifications.*`, `issues.list`, `changes.list`, `pipelines.list` |
| 2   | Ciclo di vita change: create, edit, ready, review, approve, abandon, close         | `changes`           | `changes.create/update`, `reviews.create`                                        |
| 3   | Refs sheet: branch, tag, default, compare                                          | `code`              | `git.refs` (nuovo), `git.compare`                                                |
| 4   | File edit / new / delete                                                           | `code`              | `git.blob`, nuova op `files.put` + commit                                        |
| 5   | File history + pannello riga                                                       | `code`              | `git.commits?path`, `git.blame`, `repos.provenance`                              |
| 6   | Ricerca entità + file nel repo                                                     | `/search`           | `search.query`, `git.tree`                                                       |
| 7   | Issue essentials: editor label/assignee, close reason, filtri, milestone, template | `issues`            | `issues.*`, `labels.*`                                                           |
| 8   | Follow a tre livelli                                                               | `repo`, dettagli    | preferenze + notifiche                                                           |
| 9   | Sicurezza account: 2FA, passkey, SSH, sessioni                                     | `settings/security` | auth                                                                             |
| 10  | Pulizia: unire le sezioni, togliere i controlli finti                              | tutte               | —                                                                                |

### Release 2 — “Open” (P0)

Obiettivo: chi è fuori dal team può contribuire senza invito, e ha un’identità.

| #   | Cosa                                                                                 | Schermata                      | API                                                                         |
| --- | ------------------------------------------------------------------------------------ | ------------------------------ | --------------------------------------------------------------------------- |
| 11  | Fork: dialog, lista, sync, detach                                                    | header repo + sheet            | `repos.fork`, `repos.forks.list`, `repos.fork.sync`, `repos.detach` (nuove) |
| 12  | Change cross-repo: head nel fork, base nell’upstream, chip “from”                    | `changes`                      | `changes.create` con `headRepo`                                             |
| 13  | Policy fork: chi può aprire change, approvazione first-time, niente secret nei check | `repo/settings`                | policy engine                                                               |
| 14  | CODEOWNERS + review requests                                                         | `changes`, `repo/settings`     | parser + `reviews`                                                          |
| 15  | Sub-issue a un livello                                                               | `issues`                       | `issues.parent` (nuovo)                                                     |
| 16  | Reactions e lock conversazione                                                       | `issues`, `changes`            | nuove                                                                       |
| 17  | Topics e moderazione minima (report, block, limiti)                                  | `repo`, profilo                | nuove                                                                       |
| 18  | Profilo come codice (`profile.md`)                                                   | `/$handle`, `settings/profile` | `accounts.profile` + `profile.md`                                           |
| 19  | Achievements verificabili                                                            | `/$handle`                     | calcolo da eventi                                                           |

### Release 3 — “Find & Trust” (P0)

Obiettivo: si trova il codice e si sa se fidarsi.

| #   | Cosa                                                                | Schermata          | API                     |
| --- | ------------------------------------------------------------------- | ------------------ | ----------------------- |
| 20  | Ricerca globale nel codice: indice, worker, tab Code, qualificatori | `/search`          | `search.code` (nuova)   |
| 21  | Secret scanning + push protection                                   | push, `trust`      | nuove                   |
| 22  | AI security review normalizzata nei findings                        | `changes`          | `findings.*` + reviewer |
| 23  | Quality gate: lint, typecheck, test, coverage                       | `trust`, `changes` | checks                  |
| 24  | Verifica formale come evidence                                      | `trust`, `changes` | evidence                |
| 25  | Dependency advisories + update semplificato                         | `trust`            | OSV + change            |
| 26  | Trust sheet + Trust card + policy `trust.require`                   | `trust`, `changes` | nuove                   |
| 27  | Signed commits (SSH)                                                | `trust`, `changes` | auth                    |

### Release 4 — “Team” (P1)

| #   | Cosa                                                                 | Schermata                          |
| --- | -------------------------------------------------------------------- | ---------------------------------- |
| 28  | Merge queue, auto-merge, conflict editor, revert, auto-delete branch | `changes`                          |
| 29  | Issue avanzate: milestone, filtri salvati, paginazione               | `issues`                           |
| 30  | Pipeline: dispatch, artifacts, environments                          | `pipelines`                        |
| 31  | Release: edit, note automatiche, prerelease, immutabilità, tag       | `releases`                         |
| 32  | Webhooks UI e OAuth apps                                             | `settings/agents`, `repo/settings` |
| 33  | Org: People & teams, outside collaborators, org rules, richiesta 2FA | `organizations`                    |
| 34  | Saved view nella Work queue                                          | `/work`                            |

### Release 5 — “Superficie” (P2)

Activity sheet con i grafici, consolidamento profilo, fatture via portale, accessibilità e aspetto, SSO se arriva un cliente enterprise.

---

## 6. Cosa migliorare (non aggiungere)

1. **Work**: deve dire cosa fare, non raccontare. “Needs you” sopra la piega.
2. **Change**: quattro tab diventano tre; la Trust card sta nell’Overview.
3. **Issue**: gli editor mancanti sono il vero salto, non nuove viste.
4. **Repo settings**: nove sezioni sono troppe per sette concetti.
5. **Policy**: aggiungere `path_owners` e leggere CODEOWNERS, senza due verità.
6. **Pipelines**: il run è già buono; mancano artifacts e dispatch.
7. **Releases**: va completata (edit, note, tag), non riscritta.
8. **Profilo**: Overview assorbe i repo, il `profile.md`, gli achievements.

---

## 7. Cosa togliere subito

- **Mirrors**: switch “Leaving a host” è stato locale; le flag `carries` sono fisse.
- **Integrazioni repo**: i form per gruppo non vengono salvati. O si persistono o si tolgono.
- **Privacy**: Export/Delete senza handler duplicano Plan and data.
- **Dashboard**: “Reconnect” punta a `dana/gitfs` fisso.
- **Contact sales**: submit finto.
- **Wiki**: toggle che non porta a nessuna pagina.
- **Compare**: redirect a `/#compare`.
- **Insights tab**: diventa un pannello.
- **Downloads** come sezione: diventa un campo del profilo.
- **Design page**: resta interno, fuori dalla navigazione.
- **Fork come gate di login**: fino alla Release 2 non deve sembrare completo.

---

## 8. Cosa non fare, e perché

| Cosa                                                                  | Perché no                                                                              |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Projects                                                              | Prodotto di planning con un suo modello dati; chi lo vuole usa Linear e ci si collega. |
| Wiki                                                                  | Secondo sistema di documentazione con permessi e storia propri; il repo ha markdown.   |
| Discussions                                                           | Forum con categorie, moderazione e ranking: un altro prodotto.                         |
| Packages                                                              | Sei registry da mantenere; releases + install commands coprono la distribuzione.       |
| Pages / Codespaces                                                    | Hosting e IDE cloud: fuori dal forge.                                                  |
| Marketplace                                                           | Richiede ecosistema di terzi e un modello di fiducia che non abbiamo.                  |
| GraphQL / GitHub Apps                                                 | REST + SDK + MCP coprono agenti e integrazioni.                                        |
| CodeQL / AI Scan proprietari                                          | Scanner pluggable e agenti; non costruiamo un motore di analisi.                       |
| Security campaigns, SBOM prodotto                                     | Fuori scala per il target.                                                             |
| Issue types, status, custom fields, dependencies, projects field, pin | Project management travestito; le task list e le sub-issue bastano.                    |
| Saved replies, slash commands                                         | L’agente scrive markdown.                                                              |
| Merge method per PR                                                   | Resta policy di repo; l’auto-delete del branch è un setting a parte.                   |
| Copilot clone                                                         | Il modello lo sceglie il client; diamo contesto e handoff.                             |

---

## 9. Rimandato, non rifiutato

| Cosa                                     | Quando                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Git LFS                                  | Quando lo storage supporta il batch API e c’è un cliente che lo chiede; oggi release assets e uploads bastano. |
| Mobile / desktop                         | Dopo la parità web.                                                                                            |
| Followers/following, stars page          | Dopo il profilo come codice.                                                                                   |
| PDF, notebook, CSV, STL                  | Se richiesto.                                                                                                  |
| Code navigation, github.dev              | Se richiesto.                                                                                                  |
| SSO / SCIM / EMU                         | Con un cliente enterprise.                                                                                     |
| Security advisories pubbliche            | Se cresce il lato OSS.                                                                                         |
| Org dashboard, README, custom properties | Dopo la Release 5.                                                                                             |
| Deployment previews                      | Con ambienti veri.                                                                                             |

---

## 10. Decisioni prese

1. **Fork: sì.** È il ponte con l’open source. Release 2, con change cross-repo, sync e approvazione first-time.
2. **Ricerca globale nel codice: sì.** Release 3, indice con ACL in query.
3. **Trust: sì, semplificato.** Secret scanning, AI review, quality gate, verifica formale come evidence, dipendenze. Non un clone di CodeQL o Dependabot.
4. **CODEOWNERS: sì.** Si legge il file; la policy resta come strato aggiuntivo.
5. **Sub-issue: sì, un livello.** Tag/label personalizzati sì; tipi, status e campi tipizzati no.
6. **Reactions e lock: sì.**
7. **Achievements: sì.** Set curato, verificabile, niente punti.
8. **Profilo come codice: sì.** `profile.md` con limiti, non una pagina di toggle.
9. **Merge method per PR: no.** Resta policy di repo. Auto-delete branch: sì, setting separato.
10. **Projects: no.**
11. **LFS: rimandato**, con motivo tecnico.
12. **Mobile/desktop: rimandato**, non rifiutato.
13. **Copilot clone: no.**

---

## 11. Ordine di lavoro

1. **Prima la coda.** Work, ciclo di vita change, refs, edit, blame, issue essentials.
2. **Poi l’esterno.** Fork, change cross-repo, CODEOWNERS, profilo come codice, achievements.
3. **Poi fiducia e ricerca.** Indice globale, secret scanning, AI review, quality, dipendenze, Trust sheet.
4. **Poi il team.** Merge queue, issue avanzate, pipeline, release, org.
5. **Poi la superficie.** Activity, profilo, fatture, accessibilità.
6. **Mai in parallelo.** Ogni schermata nasce da una fusione o da un’API pronta; se richiede un modello dati nuovo, si rimanda.

---

## Appendice — Mappa vecchio → nuovo

| Oggi                                                                  | Dopo                                                  |
| --------------------------------------------------------------------- | ----------------------------------------------------- |
| `/dashboard`                                                          | `/work`                                               |
| `/inbox` (redirect)                                                   | `/work`                                               |
| `/settings/privacy`, `/settings/notifications`, `/settings/downloads` | `/settings/preferences`, campo in `/settings/profile` |
| `/settings/accounts` + `/settings/integrations`                       | `/settings/connections`                               |
| `/settings/agents` + `/settings/runners`                              | restano separati                                      |
| `/organizations/$h/members`                                           | `/organizations/$h/people`                            |
| repo `settings?section=access` + `policies`                           | `settings?section=rules`                              |
| repo `settings?section=contributions` + `automations`                 | `settings?section=workflow`                           |
| repo `settings?section=mirrors` + `integrations`                      | `settings?section=connections`                        |
| repo `insights` tab                                                   | Activity sheet                                        |
| repo security                                                         | Trust sheet                                           |
| repo `releases` + tag                                                 | Releases & tags                                       |
| `/compare`                                                            | Refs sheet                                            |
| change tab `timeline`                                                 | Overview                                              |
| Fork (gate di login)                                                  | Dialog Fork + sheet Forks                             |
| Bio nel form profilo                                                  | `profile.md` (fonte di verità)                        |
