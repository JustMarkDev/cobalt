import { CbError, exit, print, table } from '../output'
import { accounts, activeAccount } from '../account'
import type { Command } from './types'

export const account: Command = async (
  { rest: [sub = 'list'], flags },
  ctx,
) => {
  if (sub === 'list') {
    const active = await activeAccount(ctx, flags)
    const rows = (await accounts(ctx)).map((a) => ({
      handle: a.handle,
      name: a.name,
      kind: a.kind,
      role: a.role,
      active: a.handle === active.handle,
    }))
    print(ctx, rows, () =>
      table(
        rows.map((r) => [
          r.active ? '*' : '',
          r.handle,
          r.kind,
          String(r.role),
          r.name,
        ]),
        ['', 'ACCOUNT', 'KIND', 'ROLE', 'NAME'],
      ),
    )
    return
  }
  throw new CbError(
    'unknown_command',
    `account ${sub} is not a command.`,
    'cb account --help lists them.',
    exit.usage,
  )
}
