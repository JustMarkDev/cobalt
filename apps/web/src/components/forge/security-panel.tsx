import * as React from 'react'
import { BlocksPanel } from './blocks-panel'
import { useMe } from '~/lib/auth/accounts'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  DesktopIcon,
  KeyIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
} from '@phosphor-icons/react'
import { encode } from 'uqr'
import type { SecurityEvent } from '@cobaltforge/sdk'
import { Chip, EmptyState, Panel, SectionLabel } from './bits'
import { CopyField } from './repo-shell'
import { PasswordInput } from './auth'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { authClient } from '~/lib/auth/client'
import type { SessionInfo } from '~/lib/auth/client'
import { op, useOp, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  )
}

function Done({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="text-sm text-success">
      {children}
    </p>
  )
}

function Labelled({
  id,
  label,
  children,
}: {
  id: string
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  )
}

export function SecurityPanel() {
  return (
    <div className="max-w-3xl space-y-10">
      <PasswordSection />
      <TwoFactorSection />
      <SshKeysSection />
      <SessionsSection />
      <MyBlocks />
      <SecurityLog />
    </div>
  )
}

function MyBlocks() {
  const me = useMe()
  if (!me) return null
  return (
    <React.Suspense fallback={null}>
      <BlocksPanel account={me.handle} who="you" />
    </React.Suspense>
  )
}

function PasswordSection() {
  const [current, setCurrent] = React.useState('')
  const [next, setNext] = React.useState('')
  const [again, setAgain] = React.useState('')
  const [others, setOthers] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [done, setDone] = React.useState(false)
  const queries = useQueryClient()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setDone(false)
    if (next.length < 8)
      return setError('Use a new password of at least 8 characters.')
    if (next !== again) return setError('The two new passwords differ.')
    setBusy(true)
    setError(null)
    const r = await authClient.security.changePassword({
      current,
      next,
      signOutOthers: others,
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    setCurrent('')
    setNext('')
    setAgain('')
    setDone(true)
    void queries.invalidateQueries({ queryKey: ['auth'] })
    void queries.invalidateQueries({ queryKey: ['cb', 'security_log.list'] })
  }
  return (
    <section className="space-y-3">
      <SectionLabel>Password</SectionLabel>
      <Panel as="div" className="p-5">
        <form onSubmit={submit} className="max-w-sm space-y-4" noValidate>
          <Labelled id="pw-current" label="Current password">
            <PasswordInput
              id="pw-current"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              disabled={busy}
            />
          </Labelled>
          <Labelled id="pw-next" label="New password">
            <PasswordInput
              id="pw-next"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              disabled={busy}
            />
          </Labelled>
          <Labelled id="pw-again" label="New password again">
            <PasswordInput
              id="pw-again"
              autoComplete="new-password"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
              disabled={busy}
            />
          </Labelled>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={others}
              onChange={(e) => setOthers(e.target.checked)}
              disabled={busy}
            />
            Sign out every other browser
          </label>
          {error && <Problem>{error}</Problem>}
          {done && <Done>Password changed.</Done>}
          <Button
            type="submit"
            variant="brand"
            disabled={busy || !current || !next || !again}
          >
            {busy ? 'Changing…' : 'Change password'}
          </Button>
        </form>
      </Panel>
    </section>
  )
}

function Qr({ value }: { value: string }) {
  const { data, size } = encode(value, { border: 2, ecc: 'M' })
  const cells: Array<string> = []
  data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) cells.push(`M${x} ${y}h1v1h-1z`)
    }),
  )
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code to scan with your authenticator app"
      className="size-44 rounded-lg bg-white p-1"
      shapeRendering="crispEdges"
    >
      <path d={cells.join('')} fill="black" />
    </svg>
  )
}

function RecoveryCodes({ codes }: { codes: Array<string> }) {
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Save these recovery codes somewhere safe. Each signs you in once if you
        lose your authenticator. They are not shown again.
      </p>
      <ul className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-3 font-mono text-sm sm:grid-cols-3">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <Button
        size="sm"
        onClick={() => void navigator.clipboard.writeText(codes.join('\n'))}
      >
        Copy all
      </Button>
    </div>
  )
}

type Setup = { uri: string; codes: Array<string> }

function TwoFactorSection() {
  const { data: session } = authClient.useSession()
  const on = session?.user.twoFactor ?? false
  const [password, setPassword] = React.useState('')
  const [asking, setAsking] = React.useState<
    'enable' | 'disable' | 'codes' | null
  >(null)
  const [setup, setSetup] = React.useState<Setup | null>(null)
  const [code, setCode] = React.useState('')
  const [fresh, setFresh] = React.useState<Array<string> | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const queries = useQueryClient()
  const refresh = () => {
    void queries.invalidateQueries({ queryKey: ['auth'] })
    void queries.invalidateQueries({ queryKey: ['cb', 'security_log.list'] })
  }

  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    if (asking === 'enable') {
      const r = await authClient.security.startTwoFactor(password)
      setBusy(false)
      if (r.error) return setError(r.error.message)
      setSetup(r.data)
    } else if (asking === 'disable') {
      const r = await authClient.security.disableTwoFactor(password)
      setBusy(false)
      if (r.error) return setError(r.error.message)
      refresh()
    } else if (asking === 'codes') {
      const r = await authClient.security.newRecoveryCodes(password)
      setBusy(false)
      if (r.error) return setError(r.error.message)
      setFresh(r.data)
      refresh()
    }
    setPassword('')
    setAsking(null)
  }

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await authClient.security.confirmTwoFactor(code)
    setBusy(false)
    if (r.error) return setError(r.error.message)
    setFresh(setup?.codes ?? null)
    setSetup(null)
    setCode('')
    refresh()
  }

  const secret = setup
    ? (new URL(setup.uri).searchParams.get('secret') ?? '')
    : ''

  return (
    <section className="space-y-3">
      <SectionLabel>Two-factor authentication</SectionLabel>
      <Panel as="div" className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          {on ? (
            <ShieldCheckIcon className="mt-0.5 size-5 shrink-0 text-success" />
          ) : (
            <ShieldWarningIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          )}
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium">
              {on ? 'On' : 'Off'}{' '}
              {on && <Chip tone="success">Authenticator app</Chip>}
            </p>
            <p className="text-muted-foreground">
              {on
                ? 'Signing in with your password also asks for a code from your authenticator app, or a recovery code.'
                : 'Ask for a code from an authenticator app (1Password, Google Authenticator, Authy…) after your password.'}
            </p>
          </div>
        </div>

        {fresh && <RecoveryCodes codes={fresh} />}

        {setup ? (
          <form onSubmit={confirm} className="space-y-4" noValidate>
            <div className="flex flex-wrap items-start gap-5">
              <Qr value={setup.uri} />
              <div className="min-w-0 flex-1 space-y-3 text-sm">
                <p>
                  Scan the code with your authenticator app. If you cannot scan,
                  enter this key instead:
                </p>
                <CopyField value={secret} prefix="" />
                <Labelled id="tf-code" label="Code from the app">
                  <Input
                    id="tf-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="123456"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    disabled={busy}
                    className="max-w-40"
                  />
                </Labelled>
              </div>
            </div>
            {error && <Problem>{error}</Problem>}
            <div className="flex gap-2">
              <Button type="submit" variant="brand" disabled={busy || !code}>
                {busy ? 'Checking…' : 'Turn on'}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setSetup(null)
                  setCode('')
                  setError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : asking ? (
          <form
            onSubmit={withPassword}
            className="max-w-sm space-y-3"
            noValidate
          >
            <Labelled id="tf-password" label="Your password">
              <PasswordInput
                id="tf-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
                autoFocus
              />
            </Labelled>
            {error && <Problem>{error}</Problem>}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant={asking === 'disable' ? 'danger' : 'brand'}
                disabled={busy || !password}
              >
                {asking === 'enable'
                  ? 'Continue'
                  : asking === 'disable'
                    ? 'Turn off two-factor'
                    : 'Make new codes'}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setAsking(null)
                  setPassword('')
                  setError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            {on ? (
              <>
                <Button onClick={() => setAsking('codes')}>
                  New recovery codes
                </Button>
                <Button variant="danger" onClick={() => setAsking('disable')}>
                  Turn off
                </Button>
              </>
            ) : (
              <Button
                variant="brand"
                onClick={() => {
                  setFresh(null)
                  setAsking('enable')
                }}
              >
                Set up two-factor
              </Button>
            )}
          </div>
        )}
      </Panel>
    </section>
  )
}

function SshKeysSection() {
  const keys = useOp('ssh_keys.list', {}).data
  const write = useWrite()
  const { data: session } = authClient.useSession()
  const [title, setTitle] = React.useState('')
  const [key, setKey] = React.useState('')
  const [adding, setAdding] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await write('ssh_keys.create', {
      body: { title: title.trim(), key: key.trim() },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    setTitle('')
    setKey('')
    setAdding(false)
  }
  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Remove the key ${name}?`)) return
    const r = await write('ssh_keys.delete', { id })
    setError(r.error?.message ?? null)
  }
  const handle = session?.user.handle
  return (
    <section className="space-y-3">
      <SectionLabel>SSH and GPG keys</SectionLabel>
      <p className="max-w-prose text-sm text-muted-foreground">
        Your public keys, published at{' '}
        <code className="text-foreground">
          /v1/accounts/{handle ?? 'you'}/keys
        </code>{' '}
        so others can check that what you sign with them is yours. An SSH key
        also lets git sign in over SSH.
      </p>
      {keys.length > 0 ? (
        <Panel as="div" className="divide-y">
          {keys.map((k) => (
            <div key={k.id} className="flex items-center gap-3 p-4 text-sm">
              <KeyIcon className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{k.title}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {k.fingerprint}
                </p>
                <p className="text-xs text-muted-foreground">
                  {k.type === 'pgp' ? 'GPG' : k.type}, added{' '}
                  {timeAgo(k.created_at)}
                </p>
              </div>
              <Button size="sm" onClick={() => void remove(k.id, k.title)}>
                Remove
              </Button>
            </div>
          ))}
        </Panel>
      ) : (
        !adding && (
          <EmptyState title="No keys">
            Add an SSH key to push over SSH and sign commits, or a GPG key to
            sign them.
          </EmptyState>
        )
      )}
      {adding ? (
        <Panel as="div" className="p-5">
          <form onSubmit={add} className="space-y-4" noValidate>
            <Labelled id="ssh-title" label="Title">
              <Input
                id="ssh-title"
                placeholder="Work laptop"
                value={title}
                maxLength={100}
                onChange={(e) => setTitle(e.target.value)}
                disabled={busy}
                autoFocus
              />
            </Labelled>
            <Labelled id="ssh-key" label="Public key">
              <textarea
                id="ssh-key"
                rows={4}
                placeholder="ssh-ed25519 AAAA… you@machine, or -----BEGIN PGP PUBLIC KEY BLOCK-----"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={busy}
                className="w-full rounded-lg border bg-background px-3 py-2 font-mono text-xs focus-ring"
              />
            </Labelled>
            <p className="text-xs text-muted-foreground">
              The contents of <code>~/.ssh/id_ed25519.pub</code>, or the output
              of <code>gpg --armor --export you@example.com</code>. Never a
              private key.
            </p>
            {error && <Problem>{error}</Problem>}
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="brand"
                disabled={busy || !title.trim() || !key.trim()}
              >
                {busy ? 'Adding…' : 'Add key'}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setAdding(false)
                  setError(null)
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Panel>
      ) : (
        <>
          {error && <Problem>{error}</Problem>}
          <Button onClick={() => setAdding(true)}>Add key</Button>
        </>
      )}
    </section>
  )
}

/** "Firefox on macOS" from a user agent, or the start of it. */
export function deviceOf(ua: string | null): string {
  if (!ua) return 'Unknown device'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : null
  const os = /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Mac OS X|Macintosh/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os ?? ua.slice(0, 60)
}

function SessionsSection() {
  const { data: session } = authClient.useSession()
  const queries = useQueryClient()
  const list = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: async () => {
      const r = await authClient.security.sessions()
      if (r.error) throw new Error(r.error.message)
      return r.data
    },
  })
  const [error, setError] = React.useState<string | null>(null)
  const after = async (r: { error: { message: string } | null }) => {
    setError(r.error?.message ?? null)
    await queries.invalidateQueries({ queryKey: ['auth', 'sessions'] })
    void queries.invalidateQueries({ queryKey: ['cb', 'security_log.list'] })
  }
  const current = session?.session.id
  const rows: Array<SessionInfo> = [...(list.data ?? [])].sort(
    (a, b) =>
      Number(b.id === current) - Number(a.id === current) ||
      b.updatedAt.getTime() - a.updatedAt.getTime(),
  )
  return (
    <section className="space-y-3">
      <SectionLabel>Sessions</SectionLabel>
      <p className="max-w-prose text-sm text-muted-foreground">
        Browsers signed in to your account. Machines and tokens for agents are
        under Agents.
      </p>
      {list.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : list.isError ? (
        <Problem>{list.error.message}</Problem>
      ) : (
        <Panel as="div" className="divide-y">
          {rows.map((s) => (
            <div key={s.id} className="flex items-center gap-3 p-4 text-sm">
              <DesktopIcon className="size-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {deviceOf(s.userAgent)}{' '}
                  {s.id === current && <Chip tone="success">This browser</Chip>}
                </p>
                <p className="text-xs text-muted-foreground">
                  {s.ip ? `${s.ip}, ` : ''}signed in{' '}
                  {timeAgo(s.createdAt.toISOString())}, last active{' '}
                  {timeAgo(s.updatedAt.toISOString())}
                </p>
              </div>
              {s.id !== current && (
                <Button
                  size="sm"
                  onClick={() =>
                    void authClient.security.revokeSession(s.token).then(after)
                  }
                >
                  Sign out
                </Button>
              )}
            </div>
          ))}
        </Panel>
      )}
      {error && <Problem>{error}</Problem>}
      {rows.length > 1 && (
        <Button
          onClick={() =>
            void authClient.security.revokeOtherSessions().then(after)
          }
        >
          Sign out everywhere else
        </Button>
      )}
    </section>
  )
}

const said: Record<SecurityEvent['action'], string> = {
  account_created: 'Account created',
  signed_in: 'Signed in',
  sign_in_failed: 'Failed sign-in',
  password_changed: 'Password changed',
  password_reset: 'Password reset',
  email_changed: 'Email changed',
  two_factor_enabled: 'Two-factor turned on',
  two_factor_disabled: 'Two-factor turned off',
  recovery_codes_regenerated: 'New recovery codes made',
  session_revoked: 'A session was signed out',
  sessions_revoked: 'Other sessions were signed out',
  ssh_key_added: 'SSH key added',
  ssh_key_removed: 'SSH key removed',
}

const alarming = new Set<SecurityEvent['action']>([
  'sign_in_failed',
  'two_factor_disabled',
])

function SecurityLog() {
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'security_log.list', 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      op('security_log.list', {
        limit: 20,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
  })
  const all = pages.data?.pages.flatMap((p) => p.data) ?? []
  return (
    <section className="space-y-3">
      <SectionLabel>Security log</SectionLabel>
      {pages.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : pages.isError ? (
        <Problem>{pages.error.message}</Problem>
      ) : all.length === 0 ? (
        <EmptyState title="Nothing yet">
          Sign-ins, password and two-factor changes and SSH keys show up here.
        </EmptyState>
      ) : (
        <Panel as="div" className="divide-y">
          {all.map((e) => (
            <div
              key={e.id}
              className="flex items-start justify-between gap-3 px-4 py-3 text-sm"
            >
              <div className="min-w-0">
                <p
                  className={
                    alarming.has(e.action)
                      ? 'font-medium text-danger'
                      : 'font-medium'
                  }
                >
                  {said[e.action]}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[
                    e.detail,
                    e.user_agent ? deviceOf(e.user_agent) : null,
                    e.ip,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <time
                dateTime={e.at}
                title={new Date(e.at).toLocaleString()}
                className="shrink-0 text-xs text-muted-foreground"
              >
                {timeAgo(e.at)}
              </time>
            </div>
          ))}
        </Panel>
      )}
      {pages.hasNextPage && (
        <Button
          size="sm"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          {pages.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </section>
  )
}
