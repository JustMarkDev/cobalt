import { resolveRepo } from '../repo'
import { CbError, exit, print, table } from '../output'
import { has, str } from '../args'
import type { Command } from './types'

type Mirror = {
  id: string
  host: string
  slug: string
  direction: string
  state: string
  last_sync_at: string
}

export const mirror: Command = async (
  { rest: [sub = 'list', ...rest], flags },
  ctx,
) => {
  const repo = resolveRepo(str(flags, 'repo'))
  const api = ctx.api()
  const dry = has(flags, 'dry-run')
  if (sub === 'list') {
    const rows = (await api.get(`${repo.path}/mirrors`)).json
      .data as Array<Mirror>
    print(ctx, rows, () =>
      table(
        rows.map((m) => [m.id, m.host, m.slug, m.direction, m.state]),
        ['ID', 'HOST', 'REPO', 'DIRECTION', 'STATE'],
      ),
    )
    return
  }
  if (sub !== 'sync')
    throw new CbError(
      'unknown_command',
      `mirror ${sub} is not a command.`,
      'cb mirror --help lists them.',
      exit.usage,
    )
  const id = rest.at(0)
  if (!id)
    throw new CbError(
      'mirror_not_found',
      `mirror ${sub} needs an id.`,
      'cb mirror list shows ids.',
      exit.notFound,
    )
  const m = (await api.post(`${repo.path}/mirrors/${id}/sync`, { dryRun: dry }))
    .json as Mirror
  print(
    ctx,
    { ...m, dryRun: dry },
    () => `${dry ? 'would sync' : 'synced'} ${m.host}:${m.slug}`,
  )
}
