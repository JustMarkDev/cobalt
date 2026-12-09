import * as React from 'react'
import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import {
  AuthField,
  AuthShell,
  PasswordInput,
  SubmitButton,
} from '~/components/forge/auth'
import { Callout } from '~/components/ui/callout'
import { Input } from '~/components/ui/input'
import { TWO_FACTOR, authClient, safeRedirect } from '~/lib/auth/client'

export const Route = createFileRoute('/sign-in')({
  head: () => ({ meta: [{ title: 'Sign in · cobalt' }] }),
  validateSearch: (s: Record<string, unknown>): { redirect?: string } => ({
    redirect: safeRedirect(s.redirect),
  }),
  component: SignIn,
})

function describe(path: string): string {
  const [pathname] = path.split(/[?#]/)
  const seg = pathname.split('/').filter(Boolean)
  if (seg[0] === 'work' || seg[0] === 'dashboard' || seg[0] === 'inbox')
    return 'your work'
  if (seg[0] === 'new') return 'create a repository'
  if (seg[0] === 'settings') return 'your settings'
  if (seg[0] === 'organizations') return 'your organization'
  if (seg.length >= 2) return `${seg[0]}/${seg[1]}`
  return 'where you were going'
}

function SignIn() {
  const { redirect } = Route.useSearch()
  const router = useRouter()
  const { data: session, isPending } = authClient.useSession()
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [tried, setTried] = React.useState(false)
  const [busy, setBusy] = React.useState<'email' | 'code' | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [step, setStep] = React.useState<'password' | 'code'>('password')
  const [code, setCode] = React.useState('')
  const [recovery, setRecovery] = React.useState(false)
  const [trust, setTrust] = React.useState(false)
  const submitted = React.useRef(false)

  const target = redirect ?? '/work'
  const go = React.useCallback(
    () => router.history.push(target),
    [router, target],
  )

  React.useEffect(() => {
    if (!isPending && session && !submitted.current) go()
  }, [isPending, session, go])

  const emailError =
    tried && !/^\S+@\S+\.\S+$/.test(email) ? 'Enter a valid email.' : null
  const passwordError = tried && !password ? 'Enter your password.' : null

  const finish = async (
    run: () => ReturnType<typeof authClient.signIn.email>,
    as: typeof busy,
  ) => {
    setError(null)
    setBusy(as)
    submitted.current = true
    const { error: err } = await run()
    if (err?.code === TWO_FACTOR) {
      setBusy(null)
      submitted.current = false
      setStep('code')
      return
    }
    if (err) {
      setBusy(null)
      submitted.current = false
      setError(err.message)
      return
    }
    go()
  }

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    void finish(
      () => authClient.verifyCode({ code, recovery, trustDevice: trust }),
      'code',
    )
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (!/^\S+@\S+\.\S+$/.test(email) || !password) return
    void finish(() => authClient.signIn.email({ email, password }), 'email')
  }

  const disabled = busy !== null
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to pick up where your code and its history left off."
      footer={
        <>
          New here?{' '}
          <Link
            to="/sign-up"
            search={{ redirect }}
            className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
          >
            Create an account
          </Link>
        </>
      }
    >
      {redirect && !error && (
        <Callout>Sign in to continue to {describe(redirect)}.</Callout>
      )}
      {error && (
        <Callout tone="danger" title="Could not sign in">
          {error}
        </Callout>
      )}
      {step === 'code' ? (
        <form onSubmit={submitCode} noValidate className="space-y-4">
          <AuthField
            id="code"
            label={recovery ? 'Recovery code' : 'Authentication code'}
            hint={
              recovery
                ? 'One of the codes you saved when you turned on two-factor. Each works once.'
                : 'The 6-digit code from your authenticator app.'
            }
          >
            <Input
              id="code"
              key={String(recovery)}
              inputMode={recovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              placeholder={recovery ? 'xxxxx-xxxxx' : '123456'}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-describedby="code-note"
              disabled={disabled}
              autoFocus
            />
          </AuthField>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={trust}
              onChange={(e) => setTrust(e.target.checked)}
              disabled={disabled}
            />
            Don’t ask again on this device for 30 days
          </label>
          <SubmitButton pending={busy === 'code'}>
            {busy === 'code' ? 'Checking' : 'Verify'}
          </SubmitButton>
          <button
            type="button"
            className="text-sm text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
            onClick={() => {
              setRecovery(!recovery)
              setCode('')
              setError(null)
            }}
          >
            {recovery ? 'Use your authenticator app' : 'Use a recovery code'}
          </button>
        </form>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <AuthField id="email" label="Email" error={emailError}>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? 'email-note' : undefined}
              disabled={disabled}
              autoFocus
            />
          </AuthField>
          <AuthField
            id="password"
            label="Password"
            error={passwordError}
            aside={
              <Link
                to="/forgot-password"
                className="text-muted-foreground hover:text-foreground"
              >
                Forgot password?
              </Link>
            }
          >
            <PasswordInput
              id="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={passwordError ? true : undefined}
              aria-describedby={passwordError ? 'password-note' : undefined}
              disabled={disabled}
            />
          </AuthField>
          <SubmitButton pending={busy === 'email'}>
            {busy === 'email' ? 'Signing in' : 'Sign in'}
          </SubmitButton>
        </form>
      )}
    </AuthShell>
  )
}
