import { describe, expect, test } from 'bun:test'
import {
  codeDocOf,
  matchingLines,
  parseCodeQuery,
  passes,
  regexProblem,
  tokenize,
} from './code-search'
import { indexPending } from './code-index'
import { asPerson, gitWith, harness } from './testing'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

const enc = (s: string) => new TextEncoder().encode(s)

/** Index what is pending, as the server does after a push. */
async function indexed(h: H) {
  await indexPending((h.api as unknown as { port: DomainPort }).port, 1000)
  return h
}

const search = async (h: H, q: string, as?: string) => {
  const path = `/search/code?q=${encodeURIComponent(q)}`
  return as ? asPerson(h, as, 'GET', path) : h.call('GET', path)
}

const where = (r: { json: { data: Array<{ repo: string; path: string }> } }) =>
  r.json.data.map((m) => `${m.repo}:${m.path}`)

async function commit(h: H, path: string, content: string) {
  const base = (await h.call('GET', `${R}/git/commits?ref=main&limit=1`)).json
    .data[0].sha as string
  const r = await h.call('POST', `${R}/files`, {
    body: {
      path,
      content,
      message: `Add ${path}`,
      branch: 'main',
      base_sha: base,
    },
  })
  expect(r.status, r.text).toBe(201)
}

describe('the index of a file', () => {
  test('identifiers and their parts, the path first', () => {
    expect(tokenize('parseQuery MAX_BYTES x')).toEqual([
      'parsequery',
      'parse',
      'query',
      'max_bytes',
      'max',
      'bytes',
    ])
    const d = codeDocOf(
      'src/neg_cache.rs',
      enc('pub struct NegCache {}\nfn evict_oldest() {}\n'),
    )!
    expect(d.lang).toBe('Rust')
    expect(d.symbols).toEqual(['NegCache', 'evict_oldest'])
    expect(d.tokens.split(' ').slice(0, 3)).toEqual(['src', 'neg_cache', 'neg'])
  })

  test('binaries are not indexed', () => {
    expect(codeDocOf('a.bin', new Uint8Array([1, 0, 2]))).toBeNull()
  })

  test('qualifiers and phrases', () => {
    const q = parseCodeQuery(
      '"evict oldest" repo:Dana/GitFS lang:rust path:src cache',
    )
    expect(q).toMatchObject({
      phrases: ['evict oldest'],
      repo: ['dana/gitfs'],
      lang: ['rust'],
      path: ['src'],
      terms: ['cache'],
      grams: ['evi', 'vic', 'ict', 'old', 'lde', 'des', 'est'],
    })
    const doc = {
      path: 'src/neg_cache.rs',
      lang: 'Rust',
      tokens: 'evict oldest cache',
      grams: 'evi vic ict old lde des est cac ach che',
    }
    expect(passes(q, 'dana/gitfs', doc)).toBe(true)
    expect(passes(q, 'dana/other', doc)).toBe(false)
    expect(passes({ ...q, lang: ['go'] }, 'dana/gitfs', doc)).toBe(false)
    // The last word may be the start of a token.
    expect(passes(parseCodeQuery('evict cach'), 'dana/gitfs', doc)).toBe(true)
    expect(passes(parseCodeQuery('cach evict'), 'dana/gitfs', doc)).toBe(false)
  })

  test('a regular expression is read as one, and a slow one is refused', () => {
    expect(parseCodeQuery('/fn\\s+ev\\w+/i repo:dana/gitfs').regex).toEqual({
      source: 'fn\\s+ev\\w+',
      flags: 'i',
    })
    expect(parseCodeQuery('src/lib/ word').regex).toBeNull()
    expect(regexProblem({ source: '(a+)+$', flags: '' })).toContain('forever')
    expect(regexProblem({ source: '(\\w)\\1', flags: '' })).toContain(
      'Back-references',
    )
    expect(regexProblem({ source: '[', flags: '' })).toContain(
      'Not a regular expression',
    )
    expect(regexProblem({ source: 'fn\\s+\\w+', flags: '' })).toBeNull()
  })

  test('the lines shown are the ones that match', () => {
    const text = 'a\nlet evictOldest = 1\nb\n'
    expect(matchingLines(text, parseCodeQuery('evictoldest'))).toEqual([
      { line: 2, text: 'let evictOldest = 1' },
    ])
  })
})

describe('code search', () => {
  test('finds files in repositories you can read, with the lines that match', async () => {
    const h = await indexed(harness({ git: gitWith({}) }))
    const r = await search(h, 'negcache')
    expect(r.status).toBe(200)
    expect(where(r)).toContain('dana/gitfs:src/neg_cache.rs')
    const m = r.json.data.find(
      (x: { path: string }) => x.path === 'src/neg_cache.rs',
    )
    expect(m).toMatchObject({
      object: 'code_match',
      language: 'Rust',
      branch: 'main',
    })
    expect(m.matches[0].text).toContain('NegCache')
    expect(m.url).toContain('/dana/gitfs/code?path=src%2Fneg_cache.rs&ref=')
  })

  test('qualifiers narrow it', async () => {
    const h = await indexed(harness({ git: gitWith({}) }))
    const all = where(await search(h, 'negcache'))
    expect(all.some((x) => x.startsWith('northwind/'))).toBe(true)
    expect(
      where(await search(h, 'negcache repo:dana/gitfs')).every((x) =>
        x.startsWith('dana/gitfs:'),
      ),
    ).toBe(true)
    expect(
      where(await search(h, 'negcache lang:go')).every((x) =>
        x.endsWith('.go'),
      ),
    ).toBe(true)
    expect(
      where(await search(h, 'negcache org:northwind')).every((x) =>
        x.startsWith('northwind/'),
      ),
    ).toBe(true)
  })

  test('a push is searched once indexed; a phrase must be there as written', async () => {
    const h = harness({ git: gitWith({}) })
    await commit(
      h,
      'src/tidal.rs',
      'fn harmonic_constants() {}\n// spring tide\n',
    )
    await indexed(h)
    expect(where(await search(h, 'harmonic constants'))).toEqual([
      'dana/gitfs:src/tidal.rs',
    ])
    expect(where(await search(h, '"spring tide"'))).toEqual([
      'dana/gitfs:src/tidal.rs',
    ])
    expect(where(await search(h, '"tide spring"'))).toEqual([])
    // Quoted text is found inside a word too.
    expect(where(await search(h, '"rmonic_cons"'))).toEqual([
      'dana/gitfs:src/tidal.rs',
    ])
    expect(where(await search(h, '"rmonic_conz"'))).toEqual([])
  })

  test('a regular expression reads one repository, line by line', async () => {
    const h = harness({ git: gitWith({}) })
    await commit(h, 'src/moon.rs', 'fn lunar_day() {}\nlet period = 24.84;\n')
    await indexed(h)
    const r = await search(h, '/period = \\d+\\.\\d+/ repo:dana/gitfs')
    expect(r.status).toBe(200)
    expect(where(r)).toEqual(['dana/gitfs:src/moon.rs'])
    expect(r.json.data[0].matches).toEqual([
      { line: 2, text: 'let period = 24.84;' },
    ])
    expect(where(await search(h, '/LUNAR_DAY/i repo:dana/gitfs'))).toEqual([
      'dana/gitfs:src/moon.rs',
    ])
    const none = await search(h, '/period/')
    expect(none.status).toBe(400)
    expect(none.json.errors[0].code).toBe('regex_needs_repo')
    const slow = await search(h, '/(a+)+b/ repo:dana/gitfs')
    expect(slow.json.errors[0].code).toBe('bad_regex')
  })

  test('private code stays private; paths an access rule hides are left out', async () => {
    const h = harness({ git: gitWith({}) })
    await commit(h, 'secret/plan.rs', 'fn quarterly_plan() {}\n')
    await h.call('PUT', `${R}/access-rules/one`, {
      body: { kind: 'path', patterns: ['secret/**'], readers: ['ines'] },
    })
    await indexed(h)
    expect(where(await search(h, 'quarterly_plan'))).toEqual([
      'dana/gitfs:secret/plan.rs',
    ])
    expect(where(await search(h, 'quarterly_plan', 'stranger'))).toEqual([])
    expect(where(await search(h, 'quarterly_plan', 'ines'))).toEqual([
      'dana/gitfs:secret/plan.rs',
    ])
  })

  test('another branch is read directly, in one repository', async () => {
    const h = await indexed(harness({ git: gitWith({}) }))
    const base = (await h.call('GET', `${R}/git/commits?ref=main&limit=1`)).json
      .data[0].sha as string
    await h.call('POST', `${R}/files`, {
      body: {
        path: 'src/ebb.rs',
        content: 'fn ebb_flow() {}\n',
        message: 'Add ebb',
        branch: 'tides',
        from: 'main',
        base_sha: base,
      },
    })
    expect(where(await search(h, 'ebb_flow'))).toEqual([])
    const r = await search(h, 'ebb_flow repo:dana/gitfs branch:tides')
    expect(where(r)).toEqual(['dana/gitfs:src/ebb.rs'])
    expect(r.json.data[0].branch).toBe('tides')
    expect((await search(h, 'ebb_flow branch:tides')).status).toBe(400)
  })

  test('words are needed; qualifiers alone are not a search', async () => {
    const h = harness()
    const r = await search(h, 'lang:rust')
    expect(r.status).toBe(400)
    expect(r.json.errors[0].code).toBe('empty_query')
  })

  test('the index can be read, and asked for again by a writer', async () => {
    const h = await indexed(harness({ git: gitWith({}) }))
    const st = await h.call('GET', `${R}/code-index`)
    expect(st.json).toMatchObject({
      object: 'code_index',
      branch: 'main',
      pending: false,
    })
    expect(st.json.files).toBeGreaterThan(3)
    expect(
      (await asPerson(h, 'stranger', 'POST', `${R}/code-index`)).status,
    ).toBe(403)
    const again = await h.call('POST', `${R}/code-index`)
    expect(again.status).toBe(202)
    expect(again.json.pending).toBe(true)
    await indexed(h)
    expect((await h.call('GET', `${R}/code-index`)).json.pending).toBe(false)
  })
})
