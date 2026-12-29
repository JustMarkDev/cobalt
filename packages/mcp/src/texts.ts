import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import {
  completionsFor,
  groupHelp,
  topHelp,
  version,
  wordmark,
} from '@cobaltforge/cli/help'
import { createSxMcpServer } from './mcp'
import { schema } from '@cobaltforge/cli/schema'
import { skillBody, skillFile } from '@cobaltforge/cli/skill'
import { reviewSchema } from '@cobaltforge/cli/review'
import { commandNames } from '@cobaltforge/cli/names'

export const file = join(import.meta.dir, '../../cli/blood/texts.blood')

const raw = (s: string) => {
  let hashes = '#'
  while (s.includes(`"${hashes}`)) hashes += '#'
  return `r${hashes}"${s}"${hashes}`
}

const constant = (name: string, value: string) =>
  `pub const ${name}: str = ${raw(value)}\n`

const lookup = (name: string, entries: Record<string, string>) =>
  [
    `pub fn ${name}(name: str) -> Option<str> {`,
    '    match name {',
    ...Object.entries(entries).map(
      ([k, v]) => `        ${JSON.stringify(k)} => .Some(${raw(v)}),`,
    ),
    '        _ => .None,',
    '    }',
    '}\n',
  ].join('\n')

export async function texts(): Promise<string> {
  const [near, far] = InMemoryTransport.createLinkedPair()
  const server = createSxMcpServer()
  const client = new Client({ name: 'texts', version })
  await Promise.all([server.connect(far), client.connect(near)])
  const { tools } = await client.listTools()
  const { resources } = await client.listResources()
  const instructions = client.getInstructions() ?? ''
  await client.close()
  return [
    'namespace cb\n',
    constant('VERSION', version),
    constant('WORDMARK', wordmark(false)),
    constant('WORDMARK_ACCENT', '•'),
    constant('TOP_HELP', topHelp),
    constant('SKILL_BODY', skillBody),
    constant('SKILL_FILE', skillFile),
    constant('COMMANDS', JSON.stringify({ commands: schema }, null, 2)),
    constant('REVIEW_SCHEMA', JSON.stringify(reviewSchema)),
    constant('MCP_INSTRUCTIONS', instructions),
    constant('MCP_TOOLS', JSON.stringify(tools)),
    constant('MCP_RESOURCES', JSON.stringify(resources)),
    lookup('group_help', groupHelp),
    lookup('completion', completionsFor(commandNames)),
  ].join('\n')
}

if (import.meta.main) writeFileSync(file, await texts())
