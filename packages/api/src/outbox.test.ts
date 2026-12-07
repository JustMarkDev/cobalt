import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { internal } from '../../../convex/_generated/api'
import { queueMail } from '../../../convex/mail'
import schema from '../../../convex/schema'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const realFetch = globalThis.fetch
const g = globalThis as { __cbMailSink?: unknown }
const sink = g.__cbMailSink

type Sent = {
  url: string
  auth: string | null
  key: string | null
  body: unknown
}
// 202 accepts; a number refuses with that status (429 and 5xx retryable,
// as Nightmail marks them); 'down' is no answer at all.
type Reply = number | 'down'
let sent: Array<Sent>
let replies: Array<Reply>

beforeEach(() => {
  jest.useFakeTimers()
  process.env.NIGHTMAIL_API_KEY = 'nm_test'
  process.env.MAIL_FROM = 'cobalt <no-reply@cobaltforge.dev>'
  delete g.__cbMailSink
  sent = []
  replies = [202]
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    sent.push({
      url: req.url,
      auth: req.headers.get('authorization'),
      key: req.headers.get('idempotency-key'),
      body: await req.json(),
    })
    const r = replies[Math.min(sent.length - 1, replies.length - 1)]
    if (r === 'down') throw new TypeError('network down')
    if (r === 202)
      return Response.json({ id: 'em_1', status: 'queued' }, { status: 202 })
    return Response.json(
      {
        error: {
          code: 'X',
          message: 'no',
          requestId: 'req_1',
          retryable: r === 429 || r >= 500,
        },
      },
      { status: r },
    )
  }) as typeof fetch
})

afterEach(() => {
  jest.useRealTimers()
  globalThis.fetch = realFetch
  g.__cbMailSink = sink
  delete process.env.NIGHTMAIL_API_KEY
  delete process.env.MAIL_FROM
})

type T = Awaited<ReturnType<typeof queued>>

async function queued() {
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    queueMail(ctx, { to: 'a@example.com', subject: 's', text: 'hi' }),
  )
  return t
}

const drain = (t: T) => t.finishAllScheduledFunctions(jest.runAllTimers)
const left = (t: T) => t.run((ctx) => ctx.db.query('outbox').collect())

describe('outbox', () => {
  test('a sent message goes to Nightmail and leaves the outbox, under a key that is its own', async () => {
    const t = await queued()
    await drain(t)
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('https://nightmail.dev/v1/emails/send')
    expect(sent[0].auth).toBe('Bearer nm_test')
    expect(sent[0].key).toMatch(/^outbox\//)
    expect(sent[0].body).toEqual({
      from: 'cobalt <no-reply@cobaltforge.dev>',
      to: ['a@example.com'],
      subject: 's',
      text: 'hi',
    })
    expect(await left(t)).toEqual([])
  })

  test('a retryable refusal is tried again, under the same key', async () => {
    replies = [503, 202]
    const t = await queued()
    await drain(t)
    expect(sent).toHaveLength(2)
    expect(sent[1].key).toBe(sent[0].key)
    expect(await left(t)).toEqual([])
  })

  test('no answer at all is tried again', async () => {
    replies = ['down', 202]
    const t = await queued()
    await drain(t)
    expect(sent).toHaveLength(2)
    expect(await left(t)).toEqual([])
  })

  test('a refusal Nightmail calls final is dropped at once', async () => {
    replies = [422]
    const t = await queued()
    await drain(t)
    expect(sent).toHaveLength(1)
    expect(await left(t)).toEqual([])
  })

  test('after the last try the message is dropped', async () => {
    replies = [503]
    const t = await queued()
    await drain(t)
    expect(sent).toHaveLength(6)
    expect(await left(t)).toEqual([])
  })

  test('the sweep drops what a crash left behind', async () => {
    const t = convexTest(schema, modules)
    await t.run((ctx) =>
      ctx.db.insert('outbox', {
        to: 'a@example.com',
        subject: 's',
        text: 'hi',
        created: Date.now() - 2 * 24 * 60 * 60 * 1000,
      }),
    )
    await t.mutation(internal.mail.sweep, {})
    expect(await left(t)).toEqual([])
  })
})
