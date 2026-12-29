import { parse } from './args'
import { CbError, exit, fail, wantsJson } from './output'
import { account } from './commands/account'
import { handoff } from './commands/handoff'
import { change } from './commands/change'
import { context } from './commands/context'
import { env } from './commands/env'
import { importCommand } from './commands/import'
import { issue } from './commands/issue'
import { mirror } from './commands/mirror'
import { policy } from './commands/policy'
import { makeClient } from './client'
import type { ApiClient } from './client'
import type { Ctx } from './output'
import type { Command } from './commands/types'

const commands: Record<string, Command> = {
  import: importCommand,
  change,
  issue,
  env,
  policy,
  mirror,
  handoff,
  context,
  account,
}

export async function run(
  argv: ReadonlyArray<string>,
  io: { out: (s: string) => void; err: (s: string) => void } = {
    out: (s) => console.log(s),
    err: (s) => console.error(s),
  },
  options: { client?: ApiClient } = {},
): Promise<number> {
  const { positionals, flags } = parse(argv)
  let client = options.client
  const ctx: Ctx = {
    json: wantsJson(flags),
    ...io,
    api: () => (client ??= makeClient()),
  }
  const name = positionals.at(0)
  const rest = positionals.slice(1)
  try {
    if (name === undefined)
      throw new CbError('usage', 'No command.', '', exit.usage)
    const command = commands[name] as Command | undefined
    if (command === undefined)
      throw new CbError(
        'unknown_command',
        `${name} is not a command.`,
        'It is not one the hosted server runs.',
        exit.usage,
      )
    const code = await command({ rest, flags }, ctx)
    return code ?? exit.ok
  } catch (e) {
    if (process.env.CB_DEBUG && e instanceof Error) console.error(e.stack)
    return fail(ctx, e)
  }
}
