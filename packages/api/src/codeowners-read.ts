import { CODEOWNERS_PATHS, parseCodeowners } from './codeowners'
import type { StoredCodeowners } from './codeowners'
import type { DomainPort } from './domain/port'
import type { Principal } from './auth'

/**
 * The repository's CODEOWNERS as its default branch has it now: read from git
 * when the branch moved since it was last read, and kept. Teams are expanded
 * to their members with what `p` may see; names nobody can resolve are errors
 * on their line.
 */
export async function refreshCodeowners(
  d: DomainPort,
  owner: string,
  name: string,
  p: Principal | null,
): Promise<StoredCodeowners | null> {
  const git = d.svc.git
  const [repo, stored] = await Promise.all([
    d.getRepo(owner, name, p),
    d.getCodeowners(owner, name, p),
  ])
  if (!git.head) return stored
  const head = await git
    .head(repo.full_name, repo.default_branch)
    .catch(() => null)
  if (!head) return stored
  if (stored?.sha === head) return stored
  let found: { path: string; text: string } | null = null
  for (const path of CODEOWNERS_PATHS) {
    const bytes = await git.blob(repo.full_name, path, head).catch(() => null)
    if (bytes) {
      found = { path, text: new TextDecoder().decode(bytes) }
      break
    }
  }
  if (!found) {
    if (stored) await d.putCodeowners(owner, name, p, null)
    return null
  }
  const { rules, errors } = parseCodeowners(found.text)
  const teams: Record<string, Array<string>> = {}
  const people = new Map<string, boolean>()
  for (const r of rules)
    for (const o of r.owners) {
      if (o.includes('/')) {
        if (o in teams) continue
        const [org = '', slug = ''] = o.split('/')
        const team = p ? await d.getTeam(org, slug, p).catch(() => null) : null
        if (team) teams[o] = team.members.map((h) => h.toLowerCase())
        else {
          teams[o] = []
          errors.push({
            line: r.line,
            message: `@${o} is not a team you can see in ${org}.`,
          })
        }
      } else {
        if (!people.has(o))
          people.set(
            o,
            await d
              .getAccount(o, p)
              .then((a) => a.kind === 'person')
              .catch(() => false),
          )
        if (!people.get(o))
          errors.push({ line: r.line, message: `@${o} is not a person here.` })
      }
    }
  errors.sort((a, b) => a.line - b.line)
  const value: StoredCodeowners = {
    path: found.path,
    sha: head,
    rules,
    errors,
    teams,
  }
  await d.putCodeowners(owner, name, p, value)
  return value
}
