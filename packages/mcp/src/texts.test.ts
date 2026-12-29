import { expect, test } from 'bun:test'
import { file, texts } from './texts'

test('cb carries the current help, skill and MCP tools', async () => {
  const kept = await Bun.file(file).text()
  if (kept !== (await texts()))
    throw new Error('Run bun run --cwd packages/mcp texts.')
  expect(kept).toContain('pub const MCP_TOOLS')
})
