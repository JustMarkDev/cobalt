/**
 * Markdown issue templates, read from `.github/ISSUE_TEMPLATE/` and
 * `.cobalt/ISSUE_TEMPLATE/`. Only `.md` files: front matter with name,
 * about, title, labels and assignees, then the body. Issue forms (YAML) are
 * not read.
 */

export const TEMPLATE_DIRS = [
  '.cobalt/ISSUE_TEMPLATE/',
  '.github/ISSUE_TEMPLATE/',
]
export const TEMPLATE_MAX = 64 * 1024
export const TEMPLATES_MAX = 50

export type IssueTemplate = {
  path: string
  name: string
  about: string
  title: string
  labels: Array<string>
  assignees: Array<string>
  body: string
}

export const isTemplatePath = (p: string) =>
  TEMPLATE_DIRS.some((d) => p.startsWith(d)) &&
  /^[^/]+\.md$/i.test(p.slice(p.indexOf('ISSUE_TEMPLATE/') + 15))

const unquote = (v: string) => {
  const t = v.trim()
  return (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
    ? t.slice(1, -1)
    : t
}

const listOf = (v: string) => {
  const t = v.trim()
  const inner = t.startsWith('[') && t.endsWith(']') ? t.slice(1, -1) : t
  return inner
    .split(',')
    .map(unquote)
    .map((x) => x.trim())
    .filter(Boolean)
}

export function parseTemplate(path: string, text: string): IssueTemplate {
  const file = path.split('/').at(-1)!.replace(/\.md$/i, '')
  const out: IssueTemplate = {
    path,
    name: file,
    about: '',
    title: '',
    labels: [],
    assignees: [],
    body: text,
  }
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return out
  out.body = text.slice(m[0].length).replace(/^\r?\n/, '')
  let key: string | null = null
  for (const raw of m[1].split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(raw)
    if (item && (key === 'labels' || key === 'assignees')) {
      const v = unquote(item[1])
      if (v) out[key].push(v)
      continue
    }
    const kv = /^([A-Za-z_]+)\s*:\s*(.*)$/.exec(raw)
    if (!kv) continue
    key = kv[1].toLowerCase()
    const v = kv[2]
    if (key === 'name') out.name = unquote(v) || file
    else if (key === 'about' || key === 'description') out.about = unquote(v)
    else if (key === 'title') out.title = unquote(v)
    else if (key === 'labels' || key === 'assignees') {
      if (v.trim()) out[key] = listOf(v)
    }
  }
  out.labels = out.labels.slice(0, 50)
  out.assignees = out.assignees.slice(0, 10)
  return out
}
