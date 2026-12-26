import type { Dependency } from './deps'

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'unknown'

export type Advisory = {
  id: string
  aliases: Array<string>
  summary: string
  severity: Severity
  fixed: string | null
  url: string
}

export interface Osv {
  query: (deps: ReadonlyArray<Dependency>) => Promise<Array<Array<Advisory>>>
}

const API = 'https://api.osv.dev/v1'
const BATCH = 1000

export type Vuln = {
  id: string
  aliases?: Array<string>
  summary?: string
  details?: string
  severity?: Array<{ type: string; score: string }>
  database_specific?: { severity?: string }
  affected?: Array<{
    package?: { ecosystem?: string; name?: string }
    ranges?: Array<{ type: string; events: Array<Record<string, string>> }>
    database_specific?: { severity?: string }
  }>
}

function cvssBand(vector: string): Severity {
  const m = Object.fromEntries(
    vector
      .split('/')
      .slice(1)
      .map((p) => p.split(':') as [string, string]),
  )
  if (!m.AV) return 'unknown'
  const impact = ['C', 'I', 'A'].filter((k) => m[k] === 'H').length
  const easy = m.AV === 'N' && m.AC === 'L' && m.PR === 'N'
  if (impact >= 2 && easy) return 'critical'
  if (impact >= 1) return easy || m.AV === 'N' ? 'high' : 'medium'
  if (['C', 'I', 'A'].some((k) => m[k] === 'L')) return 'medium'
  return 'low'
}

export function severityOf(v: Vuln): Severity {
  const named = (
    v.database_specific?.severity ??
    v.affected?.find((a) => a.database_specific?.severity)?.database_specific
      ?.severity ??
    ''
  ).toLowerCase()
  if (named === 'moderate') return 'medium'
  if (['critical', 'high', 'medium', 'low'].includes(named))
    return named as Severity
  const cvss = v.severity?.find((s) => s.type.startsWith('CVSS_V3'))
  return cvss ? cvssBand(cvss.score) : 'unknown'
}

export function fixedFor(v: Vuln, dep: Pick<Dependency, 'ecosystem' | 'name'>) {
  for (const a of v.affected ?? []) {
    if (a.package?.name !== dep.name || a.package.ecosystem !== dep.ecosystem)
      continue
    for (const r of a.ranges ?? [])
      for (const e of r.events) if (e.fixed) return e.fixed
  }
  return null
}

export function advisoryOf(
  v: Vuln,
  dep: Pick<Dependency, 'ecosystem' | 'name'>,
): Advisory {
  return {
    id: v.id,
    aliases: v.aliases ?? [],
    summary: (v.summary ?? v.details ?? v.id).split('\n')[0].slice(0, 300),
    severity: severityOf(v),
    fixed: fixedFor(v, dep),
    url: `https://osv.dev/vulnerability/${v.id}`,
  }
}

export function osvClient(fetcher: typeof fetch = fetch): Osv {
  const details = new Map<string, Promise<Vuln | null>>()
  const vuln = (id: string) => {
    let p = details.get(id)
    if (!p) {
      p = fetcher(`${API}/vulns/${encodeURIComponent(id)}`)
        .then((r) => {
          if (r.status === 404) return null
          if (!r.ok) throw new Error(`OSV answered ${r.status} for ${id}.`)
          return r.json() as Promise<Vuln>
        })
        .catch((e: unknown) => {
          if (details.get(id) === p) details.delete(id)
          throw e
        })
      details.set(id, p)
      if (details.size > 20_000) details.delete(details.keys().next().value!)
    }
    return p
  }
  return {
    async query(deps) {
      const out: Array<Array<Advisory>> = []
      for (let i = 0; i < deps.length; i += BATCH) {
        const part = deps.slice(i, i + BATCH)
        const res = await fetcher(`${API}/querybatch`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            queries: part.map((d) => ({
              package: { ecosystem: d.ecosystem, name: d.name },
              version: d.version,
            })),
          }),
        })
        if (!res.ok) throw new Error(`OSV answered ${res.status}.`)
        const j = (await res.json()) as {
          results: Array<{ vulns?: Array<{ id: string }> }>
        }
        for (const [k, r] of j.results.entries()) {
          const found: Array<Advisory> = []
          for (const { id } of r.vulns ?? []) {
            const v = await vuln(id)
            if (v) found.push(advisoryOf(v, part[k]))
          }
          out.push(found)
        }
      }
      return out
    },
  }
}
