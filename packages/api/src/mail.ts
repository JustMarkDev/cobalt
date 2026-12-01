import { sendEmail } from '@nightmail/sdk'
import { createClient } from '@nightmail/sdk/client'

export type Mail = { to: string; subject: string; text: string }

export interface Mailer {
  send: (mail: Mail) => void | Promise<void>
}

export class LogMailer implements Mailer {
  send(mail: Mail) {
    console.log(
      `[mail] to ${mail.to}: ${mail.subject}\n${mail.text
        .split('\n')
        .map((l) => `       ${l}`)
        .join('\n')}`,
    )
  }
}

export class MemoryMailer implements Mailer {
  readonly sent: Array<Mail> = []
  send(mail: Mail) {
    this.sent.push(mail)
  }
}

export class NightmailMailer implements Mailer {
  private readonly client

  constructor(
    key: string,
    private readonly from: string,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.client = createClient({
      baseUrl: 'https://nightmail.dev',
      auth: (scheme) => (scheme.scheme === 'bearer' ? key : undefined),
      fetch: fetchImpl,
    })
  }

  async send(mail: Mail) {
    const { error, response } = await sendEmail({
      client: this.client,
      body: {
        from: this.from,
        to: [mail.to],
        subject: mail.subject,
        text: mail.text,
      },
    })
    if (error)
      throw new Error(
        `Nightmail refused the message to ${mail.to}: ${response?.status} ${JSON.stringify(error)}`,
      )
  }
}

export function mailerFromEnv(
  env: Record<string, string | undefined> = process.env,
): Mailer {
  return env.NIGHTMAIL_API_KEY && env.MAIL_FROM
    ? new NightmailMailer(env.NIGHTMAIL_API_KEY, env.MAIL_FROM)
    : new LogMailer()
}
