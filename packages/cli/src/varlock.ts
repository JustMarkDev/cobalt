import { dirname, join } from 'node:path'

export const AS_VARLOCK = 'CB_AS_VARLOCK'

export function varlockCommand(): Array<string> {
  return Bun.isStandaloneExecutable
    ? [process.execPath]
    : [process.execPath, '--no-env-file', join(import.meta.dir, 'main.ts')]
}

export const varlockEnv = {
  [AS_VARLOCK]: '1',
  VARLOCK_TELEMETRY_DISABLED: 'true',
}

export async function beVarlock(): Promise<void> {
  delete process.env[AS_VARLOCK]
  try {
    await import('../node_modules/varlock/dist/cli/cli-executable.mjs')
  } catch (e) {
    if (Bun.isStandaloneExecutable) throw e
    await import(
      join(dirname(require.resolve('varlock')), 'cli', 'cli-executable.mjs')
    )
  }
}
