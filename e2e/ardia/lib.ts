import { spawnSync } from 'node:child_process'

export type Context = {
  base: string
  handle: string
  repo: string
  pr: string
  session: string
  createName: string
  create: boolean
}

export type Smoke = {
  name: string
  path: (context: Context) => string
  script: (context: Context) => string
}

export function makeContext(): Context {
  return {
    base: (process.env.COBALT_E2E_BASE_URL ?? 'http://localhost:3000').replace(
      /\/$/,
      '',
    ),
    handle: process.env.COBALT_E2E_HANDLE ?? 'dana',
    repo: process.env.COBALT_E2E_REPO ?? 'gitfs',
    pr: process.env.COBALT_E2E_PR ?? '216',
    session: process.env.COBALT_E2E_SESSION ?? `cobalt-e2e-${process.pid}`,
    createName:
      process.env.COBALT_E2E_CREATE_NAME ??
      `e2e-smoke-${Date.now().toString(36)}`,
    create: process.env.COBALT_E2E_CREATE !== '0',
  }
}

export function expectations(
  label: string,
  wants: ReadonlyArray<string>,
): string {
  return `
await page.wait({ text: ${JSON.stringify(wants[0])} }).catch(() => {});
const body = await page.text();
const url = await page.url();
const title = await page.title();
const wants = ${JSON.stringify(wants)};
for (const want of wants) {
  if (!body.includes(want))
    throw new Error(${JSON.stringify(label)} + ': expected page text to contain ' + JSON.stringify(want) + '; url=' + url + ' title=' + title);
}
if (url.includes('/sign-in'))
  throw new Error(${JSON.stringify(label)} + ': the browser is signed out; sign in to ' + ${JSON.stringify(label)} + ' first');
`
}

export function ardia(): string {
  const found = process.env.ARDIA_BIN ?? Bun.which('ardia')
  if (!found)
    throw new Error(
      'ardia is not on PATH. Install the Ardia Command Line plugin, or set ARDIA_BIN.',
    )
  return found
}

function run(
  args: ReadonlyArray<string>,
  input?: string,
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(ardia(), ['browse', ...args], {
    input,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error) throw result.error
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

export function open(context: Context, path: string) {
  const result = run([
    'open',
    `${context.base}${path}`,
    '--no-changes',
    '--session',
    context.session,
  ])
  if (result.status !== 0)
    throw new Error(
      `ardia browse open ${path} failed (${result.status}): ${result.stderr || result.stdout}`,
    )
}

export function script(context: Context, body: string) {
  const result = run(
    ['script', '--session', context.session, '--timeout', '2m'],
    body,
  )
  if (result.status !== 0)
    throw new Error(
      `ardia browse script failed (${result.status}): ${result.stderr || result.stdout}`,
    )
  if (result.stdout.trim()) process.stdout.write(`${result.stdout.trim()}\n`)
}

export function close(context: Context) {
  const result = run(['close', '--session', context.session])
  if (result.status !== 0)
    process.stderr.write(
      `ardia browse close failed (${result.status}): ${result.stderr || result.stdout}\n`,
    )
}

export function smoke(
  item: Smoke,
  context: Context,
): { name: string; url: string } {
  open(context, item.path(context))
  script(context, item.script(context))
  return { name: item.name, url: `${context.base}${item.path(context)}` }
}
