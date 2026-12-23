import { SECRET_RULES } from './secret-scan'
import type { SecretHit } from './secret-scan'

export const RESOLUTIONS = [
  'removed',
  'revoked',
  'false_positive',
  'used_in_tests',
] as const
export type Resolution = (typeof RESOLUTIONS)[number]

/** How long a bypass lets that one secret through. */
export const BYPASS_MS = 60 * 60_000

export type SecretAlertRec = {
  id: string
  rule: string
  path: string
  line: number
  fingerprint: string
  hint: string
  /** The commit it was found in, and the ref pushed. */
  sha: string
  ref: string
  /** Who pushed it, or tried to. */
  by: string
  /** `blocked`: push protection stopped it; it never got in. */
  state: 'open' | 'resolved' | 'blocked'
  bypass: { by: string; reason: string } | null
  resolution: Resolution | null
  resolvedBy: string | null
  note: string | null
  created: number
  updated: number
}

export type SecretBypassRec = {
  id: string
  fingerprint: string
  by: string
  reason: string
  at: number
  expires: number
}

export const ruleName = (id: string) =>
  SECRET_RULES.find((r) => r.id === id)?.name ?? id

const iso = (t: number) => new Date(t).toISOString()

export function presentSecretAlert(full: string, a: SecretAlertRec) {
  return {
    object: 'secret_alert' as const,
    id: a.id,
    repo: full,
    rule: a.rule,
    rule_name: ruleName(a.rule),
    path: a.path,
    line: a.line,
    fingerprint: a.fingerprint,
    hint: a.hint,
    sha: a.sha,
    ref: a.ref,
    pushed_by: a.by,
    state: a.state,
    bypass: a.bypass,
    resolution: a.resolution,
    resolved_by: a.resolvedBy,
    note: a.note,
    created_at: iso(a.created),
    updated_at: iso(a.updated),
  }
}

export function presentBypass(full: string, b: SecretBypassRec) {
  return {
    object: 'secret_bypass' as const,
    id: b.id,
    repo: full,
    fingerprint: b.fingerprint,
    by: b.by,
    reason: b.reason,
    created_at: iso(b.at),
    expires_at: iso(b.expires),
  }
}

/** A hit as a new alert row, without its id and times. */
export const alertOf = (
  h: SecretHit,
  at: {
    sha: string
    ref: string
    by: string
    state: 'open' | 'blocked'
    bypass: { by: string; reason: string } | null
  },
) => ({
  rule: h.rule,
  path: h.path,
  line: h.line,
  fingerprint: h.fingerprint,
  hint: h.hint,
  ...at,
  resolution: null,
  resolvedBy: null,
  note: null,
})

/** Resolutions that let the same secret through from now on. */
export const allows = (r: Resolution | null) =>
  r === 'false_positive' || r === 'used_in_tests'
