/**
 * profile.md: a profile written as a file. YAML frontmatter for the fields,
 * markdown for the rest. The file is the source of truth; name and bio on the
 * account follow it. Shared by both stores and the web editor.
 */
import { isMap, isScalar, isSeq, parseDocument, stringify } from 'yaml'

export const PROFILE_MAX_BYTES = 16 * 1024
export const MAX_PINNED = 6
export const MAX_LINKS = 10
export const MAX_NAME = 100
export const MAX_BIO = 300
export const MAX_STATUS = 80
export const MAX_LINK_LABEL = 40
/** Hosts images may come from, besides this site's own uploads. */
export const IMAGE_HOSTS = ['img.shields.io'] as const

const KEYS = [
  'name',
  'bio',
  'status',
  'links',
  'pinned',
  'show_achievements',
] as const
const REPO = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9._-]{1,100}$/i

export type ProfileLink = { label: string; url: string }
export type ProfileFields = {
  name: string | null
  bio: string | null
  status: string | null
  links: Array<ProfileLink>
  pinned: Array<string>
  show_achievements: boolean
}
export type ParsedProfile = ProfileFields & { markdown: string }
export type ProfileProblem = { pointer: string; code: string; message: string }

const FENCE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/

/** The file for an account that never wrote one: what the account says now. */
export function defaultProfile(f: { name: string; bio: string }): string {
  return `---\n${stringify({ name: f.name, ...(f.bio ? { bio: f.bio } : {}), show_achievements: true }).trimEnd()}\n---\n`
}

/** A copy of the file with name and bio replaced, keeping the rest. */
export function withNameAndBio(
  source: string,
  f: { name: string; bio: string },
): string {
  const m = FENCE.exec(source)
  const doc = parseDocument(m ? m[1] : '')
  if (!isMap(doc.contents)) return defaultProfile(f) + source
  doc.set('name', f.name)
  doc.set('bio', f.bio)
  return `---\n${doc.toString().trimEnd()}\n---\n${m ? source.slice(m[0].length) : source}`
}

const problem = (pointer: string, message: string, code = 'invalid') => ({
  pointer,
  code,
  message,
})

/** Line numbers of the markdown that are not inside code. */
function proseLines(markdown: string): Array<[number, string]> {
  const out: Array<[number, string]> = []
  let fenced: string | null = null
  markdown.split('\n').forEach((raw, i) => {
    const fence = /^\s*(`{3,}|~{3,})/.exec(raw)
    if (fence) {
      if (fenced === null) fenced = fence[1][0]
      else if (fence[1][0] === fenced) fenced = null
      return
    }
    if (fenced !== null || /^( {4}|\t)/.test(raw)) return
    out.push([i + 1, raw.replace(/`+[^`]*`+/g, '')])
  })
  return out
}

/** Is this image address one profiles may show? */
export function imageAllowed(src: string): boolean {
  if (/^\/uploads\/[\w-]+$/.test(src)) return true
  try {
    const u = new URL(src)
    return (
      u.protocol === 'https:' &&
      ((IMAGE_HOSTS as ReadonlyArray<string>).includes(u.hostname) ||
        /^\/uploads\/[\w-]+$/.test(u.pathname))
    )
  } catch {
    return false
  }
}

function checkMarkdown(
  markdown: string,
  startLine: number,
): Array<ProfileProblem> {
  const out: Array<ProfileProblem> = []
  for (const [n, line] of proseLines(markdown)) {
    const at = `line ${n + startLine}`
    if (/<\/?[a-z!][^>]*>/i.test(line))
      out.push(
        problem(
          '/markdown',
          `${at}: HTML is not allowed; use markdown.`,
          'html_not_allowed',
        ),
      )
    if (/\]\(\s*(javascript|data|vbscript):/i.test(line))
      out.push(
        problem(
          '/markdown',
          `${at}: links must be http, https or mailto.`,
          'unsafe_link',
        ),
      )
    for (const img of line.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g))
      if (!imageAllowed(img[1]))
        out.push(
          problem(
            '/markdown',
            `${at}: images come from your uploads or ${IMAGE_HOSTS.join(', ')}; ${img[1]} is neither.`,
            'image_host',
          ),
        )
  }
  return out
}

const text = (
  v: unknown,
  pointer: string,
  max: number,
  out: Array<ProfileProblem>,
): string | null => {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string') {
    out.push(problem(pointer, 'Must be text.'))
    return null
  }
  const s = v.trim()
  if (s.length > max) out.push(problem(pointer, `At most ${max} characters.`))
  if (/[\r\n]/.test(s)) out.push(problem(pointer, 'Must be one line.'))
  return s || null
}

/**
 * Parse and check a profile.md. Every problem has a pointer: `/frontmatter/…`
 * for a field, `/markdown` for the body (the message names the line), or
 * `/source` for the file as a whole.
 */
export function parseProfile(
  source: string,
):
  | { ok: true; profile: ParsedProfile }
  | { ok: false; errors: Array<ProfileProblem> } {
  const errors: Array<ProfileProblem> = []
  if (new TextEncoder().encode(source).length > PROFILE_MAX_BYTES)
    return {
      ok: false,
      errors: [
        problem(
          '/source',
          `At most ${PROFILE_MAX_BYTES / 1024} KB.`,
          'too_large',
        ),
      ],
    }
  const m = FENCE.exec(source)
  const markdown = m ? source.slice(m[0].length) : source
  let data: Record<string, unknown> = {}
  if (m) {
    const doc = parseDocument(m[1], { uniqueKeys: true })
    if (doc.errors.length) {
      const e = doc.errors[0]
      const line = (e.linePos?.[0].line ?? 0) + 1
      return {
        ok: false,
        errors: [
          problem(
            '/frontmatter',
            `line ${line}: ${e.message.split('\n')[0]}`,
            'yaml',
          ),
        ],
      }
    }
    if (doc.contents !== null && !isMap(doc.contents))
      return {
        ok: false,
        errors: [
          problem('/frontmatter', 'Must be fields, such as name: Ines.'),
        ],
      }
    data = (doc.toJS() ?? {}) as Record<string, unknown>
    if (isMap(doc.contents))
      for (const item of doc.contents.items) {
        const k = isScalar(item.key) ? String(item.key.value) : ''
        if (!(KEYS as ReadonlyArray<string>).includes(k))
          errors.push(
            problem(
              `/frontmatter/${k}`,
              `Unknown field. Use ${KEYS.join(', ')}.`,
              'unknown_field',
            ),
          )
        if (k === 'links' && item.value && !isSeq(item.value))
          errors.push(problem('/frontmatter/links', 'Must be a list.'))
      }
  }
  const name = text(data.name, '/frontmatter/name', MAX_NAME, errors)
  const bio = text(data.bio, '/frontmatter/bio', MAX_BIO, errors)
  const status = text(data.status, '/frontmatter/status', MAX_STATUS, errors)

  const links: Array<ProfileLink> = []
  if (data.links !== undefined && data.links !== null) {
    if (!Array.isArray(data.links)) {
      if (!errors.some((e) => e.pointer === '/frontmatter/links'))
        errors.push(problem('/frontmatter/links', 'Must be a list.'))
    } else {
      if (data.links.length > MAX_LINKS)
        errors.push(
          problem('/frontmatter/links', `At most ${MAX_LINKS} links.`),
        )
      data.links.forEach((l: unknown, i) => {
        const at = `/frontmatter/links/${i}`
        if (typeof l !== 'object' || l === null || Array.isArray(l))
          return errors.push(problem(at, 'Each link has a label and a url.'))
        const r = l as Record<string, unknown>
        const label = text(r.label, `${at}/label`, MAX_LINK_LABEL, errors)
        if (!label) errors.push(problem(`${at}/label`, 'Give it a label.'))
        const url = typeof r.url === 'string' ? r.url.trim() : ''
        let good = false
        try {
          const u = new URL(url)
          good = u.protocol === 'https:' || u.protocol === 'mailto:'
        } catch {
          good = false
        }
        if (!good)
          errors.push(
            problem(`${at}/url`, 'Must be an https:// or mailto: address.'),
          )
        for (const k of Object.keys(r))
          if (k !== 'label' && k !== 'url')
            errors.push(
              problem(
                `${at}/${k}`,
                'Unknown field. Use label, url.',
                'unknown_field',
              ),
            )
        if (label && good) links.push({ label, url })
      })
    }
  }

  const pinned: Array<string> = []
  if (data.pinned !== undefined && data.pinned !== null) {
    if (!Array.isArray(data.pinned))
      errors.push(
        problem('/frontmatter/pinned', 'Must be a list of owner/name.'),
      )
    else {
      if (data.pinned.length > MAX_PINNED)
        errors.push(
          problem('/frontmatter/pinned', `At most ${MAX_PINNED} repositories.`),
        )
      data.pinned.forEach((p: unknown, i) => {
        const at = `/frontmatter/pinned/${i}`
        if (typeof p !== 'string' || !REPO.test(p.trim()))
          return errors.push(problem(at, 'Must be owner/name.'))
        const v = p.trim()
        if (pinned.some((x) => x.toLowerCase() === v.toLowerCase()))
          return errors.push(problem(at, `${v} is pinned twice.`))
        pinned.push(v)
      })
    }
  }

  let show = true
  if (data.show_achievements !== undefined && data.show_achievements !== null) {
    if (typeof data.show_achievements !== 'boolean')
      errors.push(
        problem('/frontmatter/show_achievements', 'Must be true or false.'),
      )
    else show = data.show_achievements
  }

  const startLine = m ? m[0].split('\n').length - 1 : 0
  errors.push(...checkMarkdown(markdown, startLine))
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    profile: {
      name,
      bio,
      status,
      links,
      pinned,
      show_achievements: show,
      markdown: markdown.trim(),
    },
  }
}
