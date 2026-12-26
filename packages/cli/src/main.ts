#!/usr/bin/env -S bun --no-env-file
import { has, parse } from './args'
import { CbError, exit, fail, wantsJson } from './output'
import {
  colorEnabled,
  completionsFor,
  groupHelp,
  topHelp,
  version,
  wordmark,
} from './help'
import { account } from './commands/account'
import { handoff } from './commands/handoff'
import { auth } from './commands/auth'
import { change } from './commands/change'
import { config } from './commands/config'
import { context } from './commands/context'
import { env } from './commands/env'
import { importCommand } from './commands/import'
import { issue } from './commands/issue'
import { mcp } from './commands/mcp'
import { mirror } from './commands/mirror'
import { pipeline } from './commands/pipeline'
import { runner } from './commands/runner'
import { policy } from './commands/policy'
import { profile } from './commands/profile'
import { repo } from './commands/repo'
import { commandsList, skill } from './commands/skill'
import { upgrade } from './commands/upgrade'
import { makeClient } from './client'
import { AS_VARLOCK, beVarlock } from './varlock'
import type { ApiClient } from './client'
import type { Ctx } from './output'
import type { Command } from './commands/types'

const commands: Record<string, Command> = {
  repo,
  import: importCommand,
  change,
  issue,
  env,
  policy,
  mirror,
  pipeline,
  runner,
  handoff,
  context,
  config,
  account,
  profile,
  auth,
  upgrade,
  skill,
  mcp,
  commands: commandsList,
}

export const commandNames = Object.keys(commands)

function closest(word: string, names: Array<string>): string | undefined {
  const dist = (a: string, b: string) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]
      row[0] = i
      for (let j = 1; j <= b.length; j++) {
        const tmp = row[j]
        row[j] = Math.min(
          row[j] + 1,
          row[j - 1] + 1,
          prev + (a[i - 1] === b[j - 1] ? 0 : 1),
        )
        prev = tmp
      }
    }
    return row[b.length]
  }
  return names
    .map((n) => [n, dist(word, n)] as const)
    .filter(([, d]) => d <= 2)
    .sort((a, b) => a[1] - b[1])
    .at(0)?.[0]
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
    if (has(flags, 'version') || name === 'version') {
      ctx.out(version)
      return exit.ok
    }
    if (name === undefined || (name === 'help' && rest.length === 0)) {
      ctx.out(`${wordmark(colorEnabled(flags))}\n\n${topHelp}`)
      return exit.ok
    }
    if (name === 'completion') {
      const shell = rest.at(0) ?? ''
      const script = completionsFor(commandNames)[shell] as string | undefined
      if (script === undefined)
        throw new CbError(
          'bad_shell',
          `${shell || '(none)'} is not a shell.`,
          'Use bash, zsh or fish.',
          exit.usage,
        )
      ctx.out(script.trimEnd())
      return exit.ok
    }
    const target = name === 'help' ? (rest.at(0) ?? '') : name
    if (name === 'help' || has(flags, 'help')) {
      const text = groupHelp[target] as string | undefined
      ctx.out(text ?? topHelp)
      return exit.ok
    }
    const command = commands[name] as Command | undefined
    if (command === undefined)
      throw new CbError(
        'unknown_command',
        `${name} is not a command.`,
        closest(name, Object.keys(commands))
          ? `Did you mean: cb ${closest(name, Object.keys(commands))}? cb commands lists everything as JSON.`
          : 'cb commands lists everything as JSON.',
        exit.usage,
      )
    const code = await command({ rest, flags }, ctx)
    return code ?? exit.ok
  } catch (e) {
    if (process.env.CB_DEBUG && e instanceof Error) console.error(e.stack)
    return fail(ctx, e)
  }
}

if (import.meta.main) {
  if (process.env[AS_VARLOCK] === '1') await beVarlock()
  else process.exitCode = await run(process.argv.slice(2))
}
