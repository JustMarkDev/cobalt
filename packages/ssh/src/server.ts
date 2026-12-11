import { createHash } from 'node:crypto'
import { Server, utils } from 'ssh2'
import { Refusal, parseCommand, serveReceive, serveUpload } from './git'
import type { Backend } from './backend'
import type { Out } from './git'
import type { AuthContext, ServerChannel } from 'ssh2'

export type SshServerOptions = {
  backend: Backend
  /** OpenSSH or PEM private keys the server proves itself with. */
  hostKeys: Array<string | Buffer>
  log?: (line: Record<string, unknown>) => void
}

export const fingerprintOf = (blob: Uint8Array) =>
  `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`

function outOf(channel: ServerChannel): Out {
  return {
    write: (chunk) =>
      new Promise((resolve, reject) => {
        if (channel.write(chunk)) return resolve()
        channel.once('drain', resolve)
        channel.once('error', reject)
      }),
    stderr: (text) => {
      channel.stderr.write(text)
    },
  }
}

/** A reply callback is missing when the client did not ask for one. */
const answer = (reply: unknown) => {
  if (typeof reply === 'function') reply()
}

export function createSshServer(o: SshServerOptions) {
  const log = o.log ?? (() => undefined)
  return new Server({ hostKeys: o.hostKeys }, (client, info) => {
    let user: string | null = null
    const known = new Map<string, string | null>()
    const who = (fingerprint: string) => {
      let held = known.get(fingerprint)
      if (held === undefined)
        held = o.backend.authenticate(fingerprint).catch(() => null) as never
      return Promise.resolve(held)
    }

    client.on('authentication', async (ctx: AuthContext) => {
      if (ctx.method !== 'publickey') return ctx.reject(['publickey'])
      const fingerprint = fingerprintOf(ctx.key.data)
      const handle = await who(fingerprint)
      known.set(fingerprint, handle)
      if (!handle) {
        log({ msg: 'unknown key', ip: info.ip, fingerprint })
        return ctx.reject(['publickey'])
      }
      if (!ctx.signature) return ctx.accept()
      const parsed = utils.parseKey(
        Buffer.from(`${ctx.key.algo} ${ctx.key.data.toString('base64')}`),
      )
      if (
        parsed instanceof Error ||
        Array.isArray(parsed) ||
        parsed.verify(ctx.blob!, ctx.signature, ctx.hashAlgo) !== true
      ) {
        log({ msg: 'bad signature', ip: info.ip, fingerprint })
        return ctx.reject(['publickey'])
      }
      user = handle
      ctx.accept()
    })

    client.on('error', () => undefined)
    client.on('ready', () => {
      client.on('session', (acceptSession) => {
        const session = acceptSession()
        let protocol: string | null = null
        session.on('env', (allow, _deny, env) => {
          if (env.key === 'GIT_PROTOCOL') protocol = env.val
          answer(allow)
        })
        session.on('pty', (_allow, deny) => answer(deny))
        session.on('shell', (accept) => {
          const channel = accept()
          channel.write(
            `Hi ${user ?? ''}. cobalt serves git over SSH, not a shell.\r\n`,
          )
          channel.exit(0)
          channel.end()
        })
        session.on('exec', (accept, reject, exec) => {
          const parsed = parseCommand(exec.command)
          if (!parsed || !user) return reject()
          const channel = accept()
          const out = outOf(channel)
          const at = `${parsed.repo.owner}/${parsed.repo.name}`
          const run =
            parsed.service === 'git-upload-pack' ? serveUpload : serveReceive
          run({
            backend: o.backend,
            user,
            repo: parsed.repo,
            protocol,
            input: {
              [Symbol.asyncIterator]: () =>
                channel.iterator({
                  destroyOnReturn: false,
                }) as AsyncIterator<Uint8Array>,
            },
            out,
          })
            .then(() => {
              log({ user, ip: info.ip, repo: at, service: parsed.service })
              channel.exit(0)
            })
            .catch((e: unknown) => {
              const text =
                e instanceof Refusal
                  ? e.message
                  : 'ERROR: something went wrong.'
              if (!(e instanceof Refusal))
                log({ msg: 'failed', repo: at, error: String(e) })
              channel.stderr.write(`${text}\n`)
              channel.exit(1)
            })
            .finally(() => channel.end())
        })
      })
    })
  })
}
