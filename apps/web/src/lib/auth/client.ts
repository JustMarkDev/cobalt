import { convexClient } from '@convex-dev/better-auth/client/plugins'
import { twoFactorClient, usernameClient } from 'better-auth/client/plugins'
import { createAuthClient } from 'better-auth/react'
import * as React from 'react'
import { isValidHandle } from '@cobaltforge/api/handles'
import { randomHandle } from '@cobaltforge/api/handles'

export type AuthUser = {
  id: string
  name: string
  email: string
  handle: string
  emailVerified?: boolean
  twoFactor?: boolean
}

export type Session = { user: AuthUser; session: { id: string } }

export type AuthError = { code: string; message: string }
export type AuthResult = { data: Session | null; error: AuthError | null }

const client = createAuthClient({
  plugins: [usernameClient(), twoFactorClient(), convexClient()],
})

export const sessionClient = client

type RawUser = {
  id: string
  name: string
  email: string
  emailVerified?: boolean
  username?: string | null
  twoFactorEnabled?: boolean | null
}

const toUser = (u: RawUser): AuthUser => ({
  id: u.id,
  name: u.name,
  email: u.email,
  handle: u.username ?? '',
  emailVerified: u.emailVerified ?? false,
  twoFactor: u.twoFactorEnabled ?? false,
})

const fail = (code: string, message: string): AuthResult => ({
  data: null,
  error: { code, message },
})

const MESSAGES: Partial<Record<string, string>> = {
  INVALID_EMAIL_OR_PASSWORD: 'Wrong email or password.',
  USER_ALREADY_EXISTS: 'An account with this email already exists.',
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:
    'An account with this email already exists.',
  USERNAME_IS_ALREADY_TAKEN: 'That address is already taken.',
  PASSWORD_TOO_SHORT: 'Use a password of at least 8 characters.',
  INVALID_PASSWORD: 'That is not your current password.',
  INVALID_CODE: 'That code is not right. Check the time on your device.',
  INVALID_BACKUP_CODE: 'That recovery code is not right, or was used.',
  TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE:
    'Too many wrong codes. Sign in with your password again.',
  INVALID_EMAIL: 'Enter a valid email.',
}

type RawError = { code?: string; message?: string; status?: number } | null

const toError = (error: RawError): AuthError => {
  const code = error?.code ?? 'UNKNOWN'
  return {
    code,
    message:
      MESSAGES[code] ??
      error?.message ??
      'Something went wrong. Try again in a moment.',
  }
}

async function current(): Promise<AuthResult> {
  const { data, error } = await client.getSession()
  if (error) return { data: null, error: toError(error) }
  if (!data) return fail('UNAUTHORIZED', 'Sign in again to continue.')
  return {
    data: { user: toUser(data.user), session: { id: data.session.id } },
    error: null,
  }
}

async function signUp(input: {
  name: string
  email: string
  password: string
  handle?: string
  callbackURL?: string
}): Promise<AuthResult> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { error } = await client.signUp.email({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
      username: input.handle ?? randomHandle(),
      callbackURL: input.callbackURL ?? '/work',
    })
    if (!error) return current()
    if (error.code !== 'USERNAME_IS_ALREADY_TAKEN' || input.handle)
      return { data: null, error: toError(error) }
  }
  return fail('ADDRESS_TAKEN', 'Could not find a free address. Try again.')
}

export const authClient = {
  useSession() {
    const { data, isPending } = client.useSession()
    const user = data?.user as RawUser | undefined
    const id = user?.id
    const name = user?.name
    const email = user?.email
    const handle = user?.username
    const verified = user?.emailVerified ?? false
    const twoFactor = user?.twoFactorEnabled ?? false
    const sessionId = data?.session.id
    const session = React.useMemo<Session | null>(
      () =>
        id && name !== undefined && email && sessionId
          ? {
              user: {
                id,
                name,
                email,
                handle: handle ?? '',
                emailVerified: verified,
                twoFactor,
              },
              session: { id: sessionId },
            }
          : null,
      [id, name, email, handle, verified, twoFactor, sessionId],
    )
    return { data: session, isPending }
  },

  signIn: {
    async email(input: {
      email: string
      password: string
    }): Promise<AuthResult> {
      const { data, error } = await client.signIn.email({
        email: input.email.trim().toLowerCase(),
        password: input.password,
      })
      if (error) return { data: null, error: toError(error) }
      if ('twoFactorRedirect' in data && data.twoFactorRedirect)
        return fail(TWO_FACTOR, 'Enter the code from your authenticator app.')
      return current()
    },
  },

  /** The second step of a sign-in that needs a code. */
  async verifyCode(input: {
    code: string
    recovery: boolean
    trustDevice: boolean
  }): Promise<AuthResult> {
    const code = input.code.replace(/\s+/g, '')
    const { error } = input.recovery
      ? await client.twoFactor.verifyBackupCode({
          code,
          trustDevice: input.trustDevice,
        })
      : await client.twoFactor.verifyTotp({
          code,
          trustDevice: input.trustDevice,
        })
    return error ? { data: null, error: toError(error) } : current()
  },

  signUp: {
    email(input: {
      name: string
      email: string
      password: string
      callbackURL?: string
    }): Promise<AuthResult> {
      return signUp(input)
    },
  },

  async updateUser(
    input: Partial<Pick<AuthUser, 'name' | 'email' | 'handle'>>,
  ): Promise<AuthResult> {
    const before = await current()
    if (!before.data) return before
    const me = before.data.user
    const handle = input.handle?.trim().toLowerCase()
    const renames = handle !== undefined && handle !== me.handle
    if (renames && !isValidHandle(handle))
      return fail('INVALID_ADDRESS', 'Use 1 to 24 letters, numbers or dashes.')
    const email = input.email?.trim().toLowerCase()
    if (email !== undefined && !/^\S+@\S+\.\S+$/.test(email))
      return fail('INVALID_EMAIL', 'Enter a valid email.')
    const name = input.name?.trim()
    if (name !== undefined && !name)
      return fail('INVALID_NAME', 'Enter your full name.')

    const changes = {
      ...(name !== undefined && name !== me.name && { name }),
      ...(renames && { username: handle }),
    }
    if (Object.keys(changes).length) {
      const { error } = await client.updateUser(changes)
      if (error)
        return error.code === 'USERNAME_IS_ALREADY_TAKEN'
          ? fail('ADDRESS_TAKEN', `cobaltforge.dev/${handle} is already taken.`)
          : { data: null, error: toError(error) }
    }
    if (email !== undefined && email !== me.email) {
      const { error } = await client.changeEmail({ newEmail: email })
      if (error) return { data: null, error: toError(error) }
    }
    return current()
  },

  async forgotPassword(input: { email: string }): Promise<{ ok: true }> {
    await client.requestPasswordReset({
      email: input.email.trim().toLowerCase(),
      redirectTo: '/reset-password',
    })
    return { ok: true }
  },

  async resetPassword(input: {
    token: string
    password: string
  }): Promise<{ error: AuthError | null }> {
    const { error } = await client.resetPassword({
      newPassword: input.password,
      token: input.token,
    })
    return { error: error ? toError(error) : null }
  },

  async sendVerification(
    email: string,
    callbackURL = '/settings/connections',
  ): Promise<{ error: AuthError | null }> {
    const { error } = await client.sendVerificationEmail({
      email,
      callbackURL,
    })
    return { error: error ? toError(error) : null }
  },

  async signOut(): Promise<void> {
    await client.signOut()
  },

  security: {
    async changePassword(input: {
      current: string
      next: string
      signOutOthers: boolean
    }): Promise<{ error: AuthError | null }> {
      const { error } = await client.changePassword({
        currentPassword: input.current,
        newPassword: input.next,
        revokeOtherSessions: input.signOutOthers,
      })
      return { error: error ? toError(error) : null }
    },

    /** Starts two-factor: a secret to scan and recovery codes. Not on until a code is checked. */
    async startTwoFactor(
      password: string,
    ): Promise<
      | { data: { uri: string; codes: Array<string> }; error: null }
      | { data: null; error: AuthError }
    > {
      const { data, error } = await client.twoFactor.enable({ password })
      if (error) return { data: null, error: toError(error) }
      if (data.method !== 'totp')
        return {
          data: null,
          error: { code: 'UNKNOWN', message: 'Two-factor is not set up here.' },
        }
      return {
        data: { uri: data.totpURI, codes: data.backupCodes },
        error: null,
      }
    },

    async confirmTwoFactor(code: string): Promise<{ error: AuthError | null }> {
      const { error } = await client.twoFactor.verifyTotp({
        code: code.replace(/\s+/g, ''),
      })
      return { error: error ? toError(error) : null }
    },

    async disableTwoFactor(
      password: string,
    ): Promise<{ error: AuthError | null }> {
      const { error } = await client.twoFactor.disable({ password })
      return { error: error ? toError(error) : null }
    },

    async newRecoveryCodes(
      password: string,
    ): Promise<
      { data: Array<string>; error: null } | { data: null; error: AuthError }
    > {
      const { data, error } = await client.twoFactor.generateBackupCodes({
        password,
      })
      if (error) return { data: null, error: toError(error) }
      return { data: data.backupCodes, error: null }
    },

    async sessions(): Promise<
      | { data: Array<SessionInfo>; error: null }
      | { data: null; error: AuthError }
    > {
      const { data, error } = await client.listSessions()
      if (error) return { data: null, error: toError(error) }
      return {
        data: data.map((x) => ({
          id: x.id,
          token: x.token,
          createdAt: new Date(x.createdAt),
          updatedAt: new Date(x.updatedAt),
          expiresAt: new Date(x.expiresAt),
          ip: x.ipAddress ?? null,
          userAgent: x.userAgent ?? null,
        })),
        error: null,
      }
    },

    async revokeSession(token: string): Promise<{ error: AuthError | null }> {
      const { error } = await client.revokeSession({ token })
      return { error: error ? toError(error) : null }
    },

    async revokeOtherSessions(): Promise<{ error: AuthError | null }> {
      const { error } = await client.revokeOtherSessions()
      return { error: error ? toError(error) : null }
    },
  },
}

export type SessionInfo = {
  id: string
  token: string
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
  ip: string | null
  userAgent: string | null
}

/** The error code of a sign-in that waits for a two-factor code. */
export const TWO_FACTOR = 'TWO_FACTOR_REQUIRED'

export function verifiedUrl(redirect?: string): string {
  const q = new URLSearchParams({ verified: '1' })
  if (redirect) q.set('redirect', redirect)
  return `/welcome?${q}`
}

export function safeRedirect(to: unknown): string | undefined {
  if (typeof to !== 'string') return undefined
  if (!to.startsWith('/') || to.startsWith('//')) return undefined
  if (/^\/(sign-in|sign-up|forgot-password|reset-password)(?:[/?#]|$)/.test(to))
    return undefined
  return to
}
