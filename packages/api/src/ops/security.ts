import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { MAX_SSH_KEYS } from '../ssh-keys'
import { afterOf, fp, listOf, pageShape } from './common'

const own = {
  auth: 'required' as const,
  scopes: ['tokens:manage' as const],
  tags: ['accounts'],
}

export const listSshKeys = defineOp({
  ...own,
  id: 'ssh_keys.list',
  summary: 'Your SSH and OpenPGP public keys',
  description: `The public keys on your account, oldest first, at most ${MAX_SSH_KEYS}. Anyone can read them at \`GET /accounts/{handle}/keys\`, to check that a commit signed with one of them is yours.`,
  method: 'GET',
  path: '/user/keys',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.SshKey),
  errors: ['forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) => d.listSshKeys(ctx.principal))
      return {
        object: 'list' as const,
        data,
        has_more: false,
        next_cursor: null,
      }
    }),
})

export const addSshKey = defineOp({
  ...own,
  id: 'ssh_keys.create',
  summary: 'Add an SSH or OpenPGP public key',
  description:
    'Paste the one line of a `.pub` file, or an armored OpenPGP public key (`gpg --armor --export <id>`). SSH keys sign commits (`gpg.format ssh`) and let `git` sign in over SSH; OpenPGP keys sign commits. Ed25519, ECDSA, security keys (`sk-…`) and RSA of 2048 bits or more are accepted; the comment after an SSH key is dropped. A key can be on one account only. Shows up in your security log.',
  method: 'POST',
  path: '/user/keys',
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  body: z.strictObject({
    title: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe('A name for it, such as the machine'),
    key: z
      .string()
      .min(1)
      .max(16_000)
      .describe('The public key line, or the armored OpenPGP block'),
  }),
  response: S.SshKey,
  status: 201,
  errors: ['invalid_request', 'limit_reached', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) => d.addSshKey(ctx.principal, ctx.body, ctx.dryRun))
    }),
})

export const removeSshKey = defineOp({
  ...own,
  id: 'ssh_keys.delete',
  summary: 'Remove a public key',
  method: 'DELETE',
  path: '/user/keys/{id}',
  params: z.strictObject({ id: z.string().describe('Starts with ssh_') }),
  pool: 'write',
  safety: 'destructive',
  idempotent: true,
  dryRun: true,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.removeSshKey(ctx.principal, ctx.params.id, ctx.dryRun),
      )
      return reply(null, { status: 204 })
    }),
})

export const publicSshKeys = defineOp({
  id: 'ssh_keys.public',
  summary: 'A person’s SSH public keys',
  description:
    'Public, as on other forges: the SSH and OpenPGP keys a person added, for checking their signatures.',
  tags: ['accounts'],
  method: 'GET',
  path: '/accounts/{handle}/keys',
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: z.strictObject({ handle: z.string().describe('The account handle') }),
  response: S.listOf(S.PublicSshKey),
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) => d.publicSshKeys(ctx.params.handle))
      if (!data)
        return yield* Effect.fail(
          apiError('not_found', `No person ${ctx.params.handle}.`),
        )
      return {
        object: 'list' as const,
        data,
        has_more: false,
        next_cursor: null,
      }
    }),
})

export const listSecurityLog = defineOp({
  ...own,
  id: 'security_log.list',
  summary: 'Your security log',
  description:
    'Sign-ins and failed attempts, password and email changes, two-factor changes, revoked sessions and SSH keys, newest first. Only you can read it.',
  method: 'GET',
  path: '/user/security-log',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  query: z.strictObject({ ...pageShape }),
  response: S.listOf(S.SecurityEvent),
  errors: ['forbidden', 'cursor_mismatch'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = fp('security_log.list', ctx.principal?.handle)
      const page = yield* run((d) =>
        d.listSecurityEvents(ctx.principal, {
          after: afterOf(ctx.query.cursor, f),
          limit: ctx.query.limit,
        }),
      )
      return listOf(page.items, page.next, f)
    }),
})

export const securityOps = [
  listSshKeys,
  addSshKey,
  removeSshKey,
  publicSshKeys,
  listSecurityLog,
]
