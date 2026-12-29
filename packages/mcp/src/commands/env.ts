import { resolveRepo } from '../repo'
import { CbError, exit, print, table } from '../output'
import { str } from '../args'
import type { Command } from './types'

type Var = {
  name: string
  kind: string
  secret: boolean
  environments: Array<string>
  set: boolean | null
}
type Confirmation = {
  id: string
  state: string
  environment: string
  device: string | null
  expires_at: string | null
  confirm_url: string
}

export const env: Command = async ({ rest: [sub = 'list'], flags }, ctx) => {
  const repo = resolveRepo(str(flags, 'repo'))
  const api = ctx.api()
  const environment = str(flags, 'env') ?? 'development'

  if (sub === 'list') {
    const rows = (
      await api.get(`${repo.path}/env`, {
        query: { environment },
      })
    ).json.data as Array<Var>
    print(ctx, rows, () =>
      table(
        rows.map((v) => [
          v.name,
          v.secret ? 'secret' : 'public',
          v.set ? 'set' : 'missing',
        ]),
        ['NAME', 'KIND', environment.toUpperCase()],
      ),
    )
    return
  }

  if (sub === 'confirmations') {
    const rows = (await api.get(`${repo.path}/env/confirmations`)).json
      .data as Array<Confirmation>
    print(ctx, rows, () =>
      table(
        rows.map((c) => [
          c.id,
          c.state,
          c.environment,
          c.device ?? '',
          c.state === 'pending' ? c.confirm_url : (c.expires_at ?? ''),
        ]),
        ['CONFIRMATION', 'STATE', 'ENV', 'MACHINE', 'EXPIRES / CONFIRM AT'],
      ),
    )
    return
  }

  throw new CbError(
    'unknown_command',
    `env ${sub} is not a command.`,
    'cb env --help lists them.',
    exit.usage,
  )
}
