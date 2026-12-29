import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { createSxMcpServer } from './mcp'

serveStdio(() => createSxMcpServer())
