/**
 * Secret scanning: rules for credentials that should never be committed,
 * run on pushes, on API writes and on the diff of a change. A secret is
 * named by its rule, file and line, and known by a fingerprint (a hash of
 * the value); the value itself is never stored, logged or shown.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

export type SecretRule = {
  id: string
  name: string
  re: RegExp
}

/** Specific shapes only: each rule names a kind of credential. */
export const SECRET_RULES: ReadonlyArray<SecretRule> = [
  {
    id: 'aws_access_key',
    name: 'AWS access key ID',
    re: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
  },
  {
    id: 'aws_secret_key',
    name: 'AWS secret access key',
    re: /aws_?secret_?(?:access_?)?key['"]?\s*[:=]\s*['"]?([A-Za-z0-9/+]{40})\b/gi,
  },
  {
    id: 'github_token',
    name: 'GitHub token',
    re: /\b((?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36})\b/g,
  },
  {
    id: 'github_pat',
    name: 'GitHub fine-grained token',
    re: /\b(github_pat_[A-Za-z0-9_]{82})\b/g,
  },
  {
    id: 'gitlab_token',
    name: 'GitLab token',
    re: /\b(glpat-[A-Za-z0-9_-]{20})\b/g,
  },
  {
    id: 'slack_token',
    name: 'Slack token',
    re: /\b(xox[baprs]-[A-Za-z0-9-]{10,72})\b/g,
  },
  {
    id: 'slack_webhook',
    name: 'Slack webhook URL',
    re: /(https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{24})/g,
  },
  {
    id: 'stripe_key',
    name: 'Stripe secret key',
    re: /\b((?:sk|rk)_live_[A-Za-z0-9]{24,99})\b/g,
  },
  {
    id: 'google_api_key',
    name: 'Google API key',
    re: /\b(AIza[0-9A-Za-z_-]{35})\b/g,
  },
  {
    id: 'anthropic_key',
    name: 'Anthropic API key',
    re: /\b(sk-ant-[A-Za-z0-9_-]{32,120})\b/g,
  },
  {
    id: 'openai_key',
    name: 'OpenAI API key',
    re: /\b(sk-(?:proj-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,})\b/g,
  },
  { id: 'npm_token', name: 'npm token', re: /\b(npm_[A-Za-z0-9]{36})\b/g },
  {
    id: 'cobalt_token',
    name: 'cobalt token',
    re: /\b(cb[ofp]_[A-Za-z0-9]{32})\b/g,
  },
  {
    id: 'private_key',
    name: 'Private key',
    re: /(-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----)/g,
  },
]

export type SecretHit = {
  rule: string
  name: string
  path: string
  line: number
  /** sha256 of the value, hex: the same secret anywhere has the same one. */
  fingerprint: string
  /** The first four characters, then dots: enough to recognise it, not to use it. */
  hint: string
}

export const fingerprintOf = (value: string) =>
  bytesToHex(sha256(utf8ToBytes(value)))

const hintOf = (value: string) => `${value.slice(0, 4)}…`

/** Lines in these files are examples and tests far more often than secrets. */
const SKIPPED = /(^|\/)(node_modules|vendor|dist)\/|\.(lock|lockb|min\.js|map)$/

/** Every secret in one text; `lines` limits which lines count (1-based). */
export function scanText(
  path: string,
  text: string,
  lines?: ReadonlySet<number>,
): Array<SecretHit> {
  if (SKIPPED.test(path)) return []
  const out: Array<SecretHit> = []
  const all = text.split('\n')
  for (const [i, l] of all.entries()) {
    if (lines && !lines.has(i + 1)) continue
    if (l.length > 4000) continue
    for (const r of SECRET_RULES) {
      r.re.lastIndex = 0
      for (const m of l.matchAll(r.re)) {
        // Every rule captures the value as its first group.
        const value = m[1]
        // A private key's header alone is not the secret; the block is.
        const secret =
          r.id === 'private_key' ? all.slice(i, i + 3).join('\n') : value
        out.push({
          rule: r.id,
          name: r.name,
          path,
          line: i + 1,
          fingerprint: fingerprintOf(secret),
          hint: r.id === 'private_key' ? '-----BEGIN…' : hintOf(value),
        })
      }
    }
  }
  return out
}

/** The lines a unified diff adds, by their number in the new file. */
export function addedLines(patch: string): Map<number, string> {
  const out = new Map<number, string>()
  let n = 0
  for (const l of patch.split('\n')) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(l)
    if (h) {
      n = Number(h[1])
      continue
    }
    if (!n) continue
    if (l.startsWith('+') && !l.startsWith('+++')) out.set(n++, l.slice(1))
    else if (l.startsWith('-') && !l.startsWith('---')) continue
    else if (l.startsWith('\\')) continue
    else n++
  }
  return out
}

/** Secrets that a diff adds, file by file. */
export function scanDiff(
  files: ReadonlyArray<{ path: string; state: string; patch: string }>,
): Array<SecretHit> {
  const out: Array<SecretHit> = []
  for (const f of files) {
    if (f.state === 'deleted') continue
    const added = addedLines(f.patch)
    if (!added.size) continue
    // Scan the added lines as a text, keeping their numbers.
    const max = Math.max(...added.keys())
    const text = Array.from(
      { length: max },
      (_, i) => added.get(i + 1) ?? '',
    ).join('\n')
    out.push(...scanText(f.path, text, new Set(added.keys())))
  }
  return out
}

/** One line each, as a person reads it: never the value. */
export const describeHit = (h: SecretHit) =>
  `${h.name} in ${h.path} line ${h.line} (${h.hint}, fingerprint ${h.fingerprint.slice(0, 12)})`
