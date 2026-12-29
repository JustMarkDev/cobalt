import { CHECK_NAMES, expectsOf, listed, namesOf } from './impact'
import type { Expects } from './impact'

const OPEN = '<!-- cobalt'
const BLOCK =
  /\s*<!-- cobalt((?: (?:areas|checks)=[a-z,]*)*) -->\r?\n[^\n]*\n<!-- \/cobalt -->/g

export function toHost(c: { description: string; expects?: Expects }): string {
  const own = fromHost(c.description).description
  const e = expectsOf(c.expects ?? {})
  if (!e) return own
  const marker = [
    ...(e.areas ? [` areas=${e.areas.join(',')}`] : []),
    ...(e.checks ? [` checks=${e.checks.join(',')}`] : []),
  ].join('')
  const said = [
    ...(e.areas
      ? [e.areas.length ? `Changes ${namesOf(e.areas)}.` : 'Changes code only.']
      : []),
    ...(e.checks
      ? [`Lands after: ${listed(e.checks.map((k) => CHECK_NAMES[k]))}.`]
      : []),
  ].join(' ')
  const block = `${OPEN}${marker} -->\n${said}\n<!-- /cobalt -->`
  return own ? `${own}\n\n${block}` : block
}

export function fromHost(body: string): {
  description: string
  expects?: Expects
} {
  let expects: Expects | undefined
  const description = body.replace(BLOCK, (_, marker: string) => {
    const given = Object.fromEntries(
      marker
        .trim()
        .split(' ')
        .filter(Boolean)
        .map((part) => {
          const [key, list = ''] = part.split('=')
          return [key, list.split(',').filter(Boolean)]
        }),
    )
    expects = expectsOf(given)
    return ''
  })
  return {
    description: description === body ? body : description.trimStart(),
    ...(expects ? { expects } : {}),
  }
}
