import { createClient } from '@convex-dev/better-auth'
import { bumpAccess } from './lib/acl'
import { convex } from '@convex-dev/better-auth/plugins'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import type { BetterAuthPlugin } from 'better-auth'
import { betterAuth } from 'better-auth/minimal'
import { username } from 'better-auth/plugins/username'
import { twoFactor } from 'better-auth/plugins/two-factor'
import { logByAuthId } from './forge/security'
import type { SecurityAction } from '@cobaltforge/api/ssh-keys'
import { components, internal } from './_generated/api'
import { sendMail } from './lib/mail'
import { renderMail } from './lib/mailTemplate'
import type { MailContent } from './lib/mailTemplate'
import { tally, track } from './lib/stats'
import { env, query } from './_generated/server'
import authConfig from './auth.config'
import { RESERVED_HANDLES, isValidHandle } from '@cobaltforge/api/handles'
import { seededId } from '@cobaltforge/api/ids'
import type { GenericCtx } from '@convex-dev/better-auth'
import type { AuthFunctions } from '@convex-dev/better-auth'
import type { DataModel } from './_generated/dataModel'

const authFunctions: AuthFunctions = internal.auth

export const authComponent = createClient<DataModel>(components.betterAuth, {
  authFunctions,
  triggers: {
    user: {
      onCreate: async (ctx, user) => {
        if (!user.username) return
        const sample = await ctx.db
          .query('accounts')
          .withIndex('by_handle', (q) => q.eq('handle', user.username!))
          .unique()
        if (sample) {
          await ctx.db.patch('accounts', sample._id, { authId: user._id })
          return
        }
        const at = Date.now()
        await tally(ctx, 'account.created')
        await track(ctx, 'account.created', user.username, { via: 'sign_up' })
        await ctx.db.insert('accounts', {
          kind: 'person',
          handle: user.username,
          name: user.name,
          bio: '',
          authId: user._id,
          publicId: seededId('account', at, user.username),
          created: at,
          updated: at,
          version: 1,
          aclRev: 0,
        })
        await logByAuthId(ctx, user._id, 'account_created', {})
      },
      onUpdate: async (ctx, user, before) => {
        const account = await ctx.db
          .query('accounts')
          .withIndex('by_authId', (q) => q.eq('authId', user._id))
          .unique()
        if (!account) return
        if (
          Boolean(user.twoFactorEnabled) !== Boolean(before.twoFactorEnabled)
        ) {
          await ctx.db.patch('accounts', account._id, {
            twoFactor: Boolean(user.twoFactorEnabled),
          })
          await bumpAccess(ctx)
        }
        if (Boolean(user.twoFactorEnabled) !== Boolean(before.twoFactorEnabled))
          await logByAuthId(
            ctx,
            user._id,
            user.twoFactorEnabled
              ? 'two_factor_enabled'
              : 'two_factor_disabled',
            {},
          )
        if (user.email !== before.email)
          await logByAuthId(ctx, user._id, 'email_changed', {
            detail: `${before.email} to ${user.email}`,
          })
        if (user.name !== before.name)
          await ctx.db.patch('accounts', account._id, { name: user.name })
        if (!user.username || user.username === before.username) return
        await ctx.db.patch('accounts', account._id, { handle: user.username })
        const own = await ctx.db
          .query('handleAliases')
          .withIndex('by_handle', (q) => q.eq('handle', user.username!))
          .unique()
        if (own) await ctx.db.delete('handleAliases', own._id)
        if (before.username)
          await ctx.db.insert('handleAliases', {
            handle: before.username,
            accountId: account._id,
          })
      },
    },
  },
})

export const { onCreate, onUpdate, onDelete } = authComponent.triggersApi()

function mail(to: string, subject: string, content: MailContent) {
  const { text, html } = renderMail(content)
  return sendMail(to, subject, text, { html })
}

const taken = () =>
  new APIError('UNPROCESSABLE_ENTITY', {
    code: 'USERNAME_IS_ALREADY_TAKEN',
    message: 'That address is already taken.',
  })

async function mayTake(
  ctx: GenericCtx<DataModel>,
  handle: string,
  authId: string | null,
  siteUrl: string,
) {
  const holder: { kind: string; authId: string | null; alias: boolean } | null =
    await ctx.runQuery(internal.accounts.handleHolder, { handle })
  if (!holder) return true
  if (holder.authId) return holder.authId === authId
  const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(siteUrl)
  return local && authId === null && holder.kind === 'person' && !holder.alias
}

const THROTTLED: Partial<
  Record<string, { field: string; limit: number; windowMs: number }>
> = {
  '/sign-in/email': { field: 'email', limit: 10, windowMs: 15 * 60_000 },
  '/sign-in/username': { field: 'username', limit: 10, windowMs: 15 * 60_000 },
  '/request-password-reset': { field: 'email', limit: 5, windowMs: 3_600_000 },
  '/send-verification-email': { field: 'email', limit: 5, windowMs: 3_600_000 },
}

async function throttle(
  ctx: GenericCtx<DataModel>,
  path: string,
  body: unknown,
) {
  const rule = THROTTLED[path]
  if (!rule || !('runMutation' in ctx)) return
  const raw = (body as Record<string, unknown> | undefined)?.[rule.field]
  if (typeof raw !== 'string' || !raw) return
  const { granted, resetMs } = await ctx.runMutation(
    internal.apiStores.takeAuthLimit,
    {
      key: `auth:${path}:${raw.trim().toLowerCase().slice(0, 320)}`,
      limit: rule.limit,
      windowMs: rule.windowMs,
    },
  )
  if (granted < 1)
    throw new APIError('TOO_MANY_REQUESTS', {
      message: `Too many attempts. Try again in ${Math.ceil(resetMs / 60_000)} minutes.`,
    })
}

const REVOKES: Partial<Record<string, SecurityAction>> = {
  '/change-password': 'password_changed',
  '/revoke-session': 'session_revoked',
  '/revoke-sessions': 'sessions_revoked',
  '/revoke-other-sessions': 'sessions_revoked',
  '/two-factor/generate-backup-codes': 'recovery_codes_regenerated',
}

const SIGN_IN = new Set(['/sign-in/email', '/sign-in/username'])

/**
 * Writes the security log. A plugin, placed after two-factor, so a sign-in
 * that still waits for its code (the two-factor hook drops its session) is
 * not logged as one. A new session made for someone already signed in (on
 * turning two-factor on, or changing the password) is not a sign-in.
 */
const securityLog = (ctx: GenericCtx<DataModel>) =>
  ({
    id: 'cobalt-security-log',
    hooks: {
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (actx) => {
            if (!('runMutation' in ctx)) return
            const ua = actx.headers?.get('user-agent') ?? null
            const ip =
              actx.headers?.get('cf-connecting-ip') ??
              actx.headers?.get('x-forwarded-for')?.split(',')[0]?.trim() ??
              null
            const record = (
              authId: string,
              action: SecurityAction,
              more: {
                ip?: string | null
                userAgent?: string | null
                detail?: string | null
              } = {},
            ) =>
              ctx.runMutation(internal.forge.security.record, {
                authId,
                action,
                ip: more.ip ?? ip,
                userAgent: more.userAgent ?? ua,
                detail: more.detail ?? null,
              })
            const failed = isAPIError(actx.context.returned)
            const fresh = actx.context.newSession
            if (
              fresh &&
              !failed &&
              !actx.context.session &&
              actx.path !== '/get-session' &&
              new Date(fresh.session.createdAt).getTime() > Date.now() - 60_000
            )
              await record(fresh.user.id, 'signed_in', {
                ip: fresh.session.ipAddress ?? ip,
                userAgent: fresh.session.userAgent ?? ua,
                detail: actx.path.startsWith('/two-factor/')
                  ? 'with a two-factor code'
                  : actx.path.startsWith('/callback/')
                    ? `with ${actx.params?.id ?? 'a linked account'}`
                    : null,
              })
            const me = actx.context.session?.user.id
            const action = REVOKES[actx.path]
            if (action && me && !failed) await record(me, action)
            if (SIGN_IN.has(actx.path) && failed) {
              const body = actx.body as
                | { email?: unknown; username?: unknown }
                | undefined
              const who =
                typeof body?.email === 'string'
                  ? (
                      await actx.context.internalAdapter.findUserByEmail(
                        body.email.trim().toLowerCase(),
                      )
                    )?.user
                  : typeof body?.username === 'string'
                    ? await actx.context.adapter.findOne<{ id: string }>({
                        model: 'user',
                        where: [
                          {
                            field: 'username',
                            value: body.username.trim().toLowerCase(),
                          },
                        ],
                      })
                    : null
              if (who)
                await record(who.id, 'sign_in_failed', {
                  detail: 'wrong password',
                })
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin

export const createAuth = (ctx: GenericCtx<DataModel>) => {
  const siteUrl = env.SITE_URL
  const secret = env.BETTER_AUTH_SECRET
  const configured = Boolean(siteUrl && secret)
  const baseURL = siteUrl ?? 'http://localhost:3000'
  return betterAuth({
    baseURL,
    secret: secret ?? 'unconfigured-every-request-is-refused',
    hooks: {
      before: createAuthMiddleware(async (actx) => {
        if (!configured)
          throw new APIError('SERVICE_UNAVAILABLE', {
            message:
              'Sign-in is not configured: set SITE_URL and BETTER_AUTH_SECRET on the Convex deployment (see convex/convex.config.ts).',
          })
        await throttle(ctx, actx.path, actx.body)
      }),
    },
    database: authComponent.adapter(ctx),
    user: {
      changeEmail: {
        enabled: true,
        updateEmailWithoutVerification: false,
        sendChangeEmailConfirmation: ({ user, newEmail, url }) =>
          mail(user.email, 'Confirm the change of your cobalt email', {
            heading: 'Approve your new email',
            intro: `Someone asked to change the email of your cobalt account from ${user.email} to ${newEmail}. If it was you, approve it below.`,
            action: { label: 'Approve the change', url },
            outro:
              'If it was not you, ignore this email and change your password.',
          }),
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const handle = user.username
            if (typeof handle !== 'string')
              throw new APIError('UNPROCESSABLE_ENTITY', {
                code: 'USERNAME_REQUIRED',
                message: 'An account needs an address.',
              })
            if (!(await mayTake(ctx, handle, null, baseURL))) throw taken()
          },
        },
        update: {
          before: async (user, context) => {
            const handle = user.username
            if (typeof handle !== 'string') return
            const me = context?.context.session?.user.id ?? null
            if (!me || !(await mayTake(ctx, handle, me, baseURL))) throw taken()
          },
        },
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) =>
        mail(user.email, 'Confirm your email for cobalt', {
          heading: 'Confirm your email',
          intro: `Welcome to cobalt. Confirm that ${user.email} is yours to finish setting up your account.`,
          action: { label: 'Confirm email', url },
          outro: 'If you did not sign up for cobalt, ignore this email.',
        }),
    },
    emailAndPassword: {
      enabled: true,
      onPasswordReset: async ({ user }) => {
        if ('runMutation' in ctx)
          await ctx.runMutation(internal.forge.security.record, {
            authId: user.id,
            action: 'password_reset',
            ip: null,
            userAgent: null,
            detail: 'with an emailed link',
          })
      },
      requireEmailVerification: false,
      sendResetPassword: ({ user, url }) =>
        mail(user.email, 'Reset your cobalt password', {
          heading: 'Reset your password',
          intro: 'Someone asked to reset the password of your cobalt account.',
          action: { label: 'Choose a new password', url },
          outro:
            'If you did not ask for this, ignore this email. Your password stays as it is.',
        }),
    },
    plugins: [
      username({
        minUsernameLength: 1,
        maxUsernameLength: 24,
        usernameValidator: (value) =>
          isValidHandle(value) && !RESERVED_HANDLES.has(value),
      }),
      twoFactor({ issuer: 'cobalt' }),
      securityLog(ctx),
      convex({ authConfig }),
    ],
  })
}

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx)
    if (!user) return null
    return {
      id: user._id,
      name: user.name,
      email: user.email,
      handle: user.username ?? null,
    }
  },
})
