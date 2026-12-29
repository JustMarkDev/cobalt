import { activeAccount } from '../account'
import { has, str } from '../args'
import { CbError, exit, print } from '../output'
import { githubAccess } from '../github'
import { resolve } from '../config'
import type { Command } from './types'

const hosts = ['github', 'gitlab', 'codeberg', 'gitea'] as const
type Host = (typeof hosts)[number]

const domains: Record<string, Host> = {
  'github.com': 'github',
  'gitlab.com': 'gitlab',
  'codeberg.org': 'codeberg',
  'gitea.com': 'gitea',
}

type Connection = {
  provider: string
  login: string
  state: 'ok' | 'needs_reconnect'
  repos: number
}

const names: Record<string, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  codeberg: 'Codeberg',
}

async function needConnection(
  ctx: Parameters<Command>[1],
  host: 'gitlab' | 'codeberg',
) {
  const conns = (await ctx.api().get('/providers')).json
    .data as Array<Connection>
  const c = conns.find((x) => x.provider === host)
  if (c?.state === 'ok') return c
  const site = resolve('host').replace(/\/$/, '')
  throw new CbError(
    'not_connected',
    c
      ? `${names[host]} refused the stored token of ${c.login}: connect it again.`
      : `Connect ${names[host]} first. It is done once, in the browser.`,
    `Open ${site}/settings/connections and choose Connect next to ${names[host]}, then run this again.`,
    exit.needsHuman,
  )
}

function source(rest: Array<string>): { host: Host; slug: string } | null {
  const [a, b] = rest
  if (a && b && (hosts as ReadonlyArray<string>).includes(a))
    return { host: a as Host, slug: b.replace(/\.git$/, '') }
  if (!a) return null
  const m =
    /^(?:https?:\/\/|git@)?(?:www\.)?([a-z0-9.-]+)[/:]([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(
      a,
    )
  const host = m ? domains[m[1]] : undefined
  return m && host ? { host, slug: `${m[2]}/${m[3]}` } : null
}

export const importCommand: Command = async ({ rest, flags }, ctx) => {
  const api = ctx.api()
  const from = source(rest)
  if (!from)
    throw new CbError(
      'missing_argument',
      rest.length
        ? `${rest.join(' ')} is not a repository cb can import. It takes GitHub, GitLab and Codeberg repositories.`
        : 'import needs the repository to bring in.',
      'Example: cb import github dana/notes, or cb import https://gitlab.com/dana/notes',
      exit.usage,
    )
  if (from.host === 'gitea')
    throw new CbError(
      'missing_argument',
      'Importing from a self-hosted Gitea is not supported yet.',
      'Example: cb import github dana/notes, or cb import codeberg dana/notes',
      exit.usage,
    )
  if (from.host !== 'github') await needConnection(ctx, from.host)
  const as = str(flags, 'as')
  const [owner, name] = as?.includes('/')
    ? (as.split('/') as [string, string])
    : [(await activeAccount(ctx, flags)).handle, as]
  const dry = has(flags, 'dry-run')
  const r = await api.post('/imports', {
    body: {
      host: from.host,
      slug: from.slug,
      owner,
      ...(name ? { name } : {}),
      visibility: flags.private === true ? 'private' : 'public',
      ...(from.host === 'github' && !dry
        ? { github_access: await githubAccess(ctx, api, flags) }
        : {}),
    },
    dryRun: dry,
  })
  const created = r.headers.get('cb-outcome') === 'created'
  const full = r.json.full_name as string
  print(ctx, { ...r.json, slug: full, created, dryRun: dry }, () =>
    created
      ? `${dry ? 'would import' : 'imported'} ${from.host}:${from.slug} as ${full}. It stays in sync with ${names[from.host]} both ways until you cb mirror remove it. Anyone who can write to ${full} can push there through cobalt; ${names[from.host]}'s branch rules still apply.`
      : `${full} is already imported`,
  )
}
