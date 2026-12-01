import { sendEmail } from '@nightmail/sdk'
import { createClient } from '@nightmail/sdk/client'
import { env } from '../_generated/server'

type MailSink = (m: { to: string; subject: string; text: string }) => unknown

export class MailError extends Error {
  readonly retryable: boolean
  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'MailError'
    this.retryable = retryable
  }
}

export async function sendMail(
  to: string,
  subject: string,
  text: string,
  opts: {
    idempotencyKey?: string
    html?: string
    sender?: 'team'
  } = {},
) {
  const sink = (globalThis as { __cbMailSink?: MailSink }).__cbMailSink
  if (sink) {
    await sink({ to, subject, text })
    return
  }
  const key = env.NIGHTMAIL_API_KEY
  const from =
    opts.sender === 'team'
      ? (env.MAIL_FROM_TEAM ?? env.MAIL_FROM)
      : env.MAIL_FROM
  if (!key || !from) {
    if (local(env.SITE_URL)) console.log(`[mail] to ${to}: ${subject}\n${text}`)
    else
      console.error(
        `[mail] not sent ("${subject}"): set NIGHTMAIL_API_KEY and MAIL_FROM on this deployment`,
      )
    return
  }
  await sendNightmail(key, from, to, subject, text, opts)
}

async function sendNightmail(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  text: string,
  opts: { idempotencyKey?: string; html?: string },
) {
  const client = createClient({
    baseUrl: 'https://nightmail.dev',
    auth: (scheme) => (scheme.scheme === 'bearer' ? apiKey : undefined),
  })
  try {
    await sendEmail({
      client,
      ...(opts.idempotencyKey
        ? { headers: { 'Idempotency-Key': opts.idempotencyKey } }
        : {}),
      body: {
        from,
        to: [to],
        subject,
        text,
        ...(opts.html ? { html: opts.html } : {}),
      },
      throwOnError: true,
    })
  } catch (e) {
    throw nightmailError(e)
  }
}

// The SDK throws Nightmail's JSON error body ({ error: { code, message,
// retryable, requestId } }), or fetch's own error when there is no answer.
function nightmailError(e: unknown) {
  const err = (e as { error?: unknown } | null)?.error as
    | {
        code?: string
        message?: string
        retryable?: boolean
        requestId?: string
      }
    | undefined
  if (!err || typeof err !== 'object')
    return new MailError(`Nightmail did not answer: ${String(e)}`, true)
  return new MailError(
    `Nightmail refused the message: ${err.code ?? 'ERROR'} ${err.message ?? ''} (request ${err.requestId ?? '?'})`,
    err.retryable === true,
  )
}

function local(site: string | undefined) {
  if (!site) return true
  try {
    const host = new URL(site).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  } catch {
    return false
  }
}
