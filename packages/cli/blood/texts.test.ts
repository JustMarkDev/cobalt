import { expect, test } from 'bun:test'
import { join } from 'node:path'
import { texts } from './texts'

test('texts.blood holds the help, skill and MCP tools of the TypeScript CLI', async () => {
  const kept = await Bun.file(join(import.meta.dir, 'texts.blood')).text()
  if (kept !== (await texts()))
    throw new Error('Run bun run --cwd packages/cli texts:blood.')
  expect(kept).toContain('pub const MCP_TOOLS')
})
