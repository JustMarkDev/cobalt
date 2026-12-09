import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { has, str } from '../args'
import { CbError, exit, print, table } from '../output'
import { whoami } from '../account'
import type { Command } from './types'

type Doc = { version: number; source: string; handle: string }
type Problem = { pointer: string; message: string }

const editor = () => process.env.VISUAL || process.env.EDITOR || ''

/** Name each problem by its pointer, one per line. */
function refused(e: unknown, kept: string | null): never {
  if (!(e instanceof CbError) || e.code !== 'invalid_request') throw e
  const errors = (e.problem?.errors ?? []) as Array<Problem>
  throw new CbError(
    'invalid_request',
    [
      'profile.md was not saved:',
      ...errors.map((p) => `  ${p.pointer}  ${p.message}`),
    ].join('\n'),
    kept
      ? `Your edit is in ${kept}. Fix it and run: cb profile edit --file ${kept}`
      : 'Fix the file and run the command again.',
    exit.usage,
  )
}

export const profile: Command = async (
  { rest: [sub = 'view', ...rest], flags },
  ctx,
) => {
  const api = ctx.api()
  const handle =
    str(flags, 'account') ?? rest.at(0) ?? (await whoami(ctx)).login
  const path = `/accounts/${encodeURIComponent(handle)}/profile.md`

  if (sub === 'view') {
    const doc = (await api.get(path)).json as Doc
    print(ctx, doc, () => doc.source.trimEnd())
    return
  }

  if (sub === 'history') {
    const rows = (await api.get(`${path}/versions`)).json.data as Array<{
      version: number
      by: string
      created_at: string
      source: string
    }>
    print(ctx, rows, () =>
      table(
        rows.map((r) => [
          String(r.version),
          r.created_at.slice(0, 16).replace('T', ' '),
          r.by,
          `${new TextEncoder().encode(r.source).length} B`,
        ]),
        ['VERSION', 'WRITTEN', 'BY', 'SIZE'],
      ),
    )
    return
  }

  if (sub === 'edit') {
    const current = (await api.get(path)).json as Doc
    const file = str(flags, 'file')
    let source: string
    let kept: string | null = null
    if (file !== undefined)
      source = readFileSync(file === '-' ? 0 : file, 'utf8')
    else {
      const ed = editor()
      if (!ed || !process.stdin.isTTY)
        throw new CbError(
          'missing_argument',
          'profile edit needs an editor or a file.',
          'Set EDITOR, or pass --file profile.md (--file - reads stdin). cb profile view prints the current file.',
          exit.usage,
        )
      kept = join(mkdtempSync(join(tmpdir(), 'cb-profile-')), 'profile.md')
      writeFileSync(kept, current.source)
      const r = spawnSync(`${ed} "${kept}"`, { stdio: 'inherit', shell: true })
      if (r.status !== 0)
        throw new CbError(
          'editor_failed',
          `${ed} exited with ${r.status}.`,
          `Your file is in ${kept}.`,
          exit.error,
        )
      source = readFileSync(kept, 'utf8')
      if (source === current.source) {
        print(ctx, current, () => 'No change.')
        return
      }
    }
    const dry = has(flags, 'dry-run')
    const saved = await api
      .put(path, {
        body: { source, base_version: current.version },
        dryRun: dry,
      })
      .catch((e: unknown) => refused(e, kept ?? file ?? null))
    const doc = saved.json as Doc
    print(ctx, doc, () =>
      dry
        ? `profile.md is valid; would be version ${doc.version}.`
        : `Saved profile.md, version ${doc.version}.`,
    )
    return
  }

  throw new CbError(
    'unknown_command',
    `cb profile has no ${sub}.`,
    'Use view, edit or history.',
    exit.usage,
  )
}
