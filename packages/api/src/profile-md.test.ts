import { describe, expect, test } from 'bun:test'
import {
  defaultProfile,
  imageAllowed,
  parseProfile,
  withNameAndBio,
} from './profile-md'

const good = `---
name: Ines
bio: Maintainer, distributed systems
status: Reviewing changes until Friday
links:
  - label: Site
    url: https://ines.dev
pinned: [dana/gitfs]
show_achievements: false
---
I work on **gitfs**.

![badge](https://img.shields.io/badge/a-b-blue)

\`\`\`html
<div>code is fine</div>
\`\`\`
`

const pointers = (s: string) => {
  const r = parseProfile(s)
  if (r.ok) throw new Error('expected problems')
  return r.errors.map((e) => e.pointer)
}

describe('profile.md', () => {
  test('a good file parses into fields and markdown', () => {
    const r = parseProfile(good)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.profile).toMatchObject({
      name: 'Ines',
      bio: 'Maintainer, distributed systems',
      status: 'Reviewing changes until Friday',
      links: [{ label: 'Site', url: 'https://ines.dev' }],
      pinned: ['dana/gitfs'],
      show_achievements: false,
    })
    expect(r.profile.markdown.startsWith('I work on **gitfs**.')).toBe(true)
  })

  test('no frontmatter is markdown only', () => {
    const r = parseProfile('Hello.')
    expect(r.ok && r.profile).toMatchObject({
      name: null,
      markdown: 'Hello.',
      show_achievements: true,
    })
  })

  test('each problem points at its field', () => {
    expect(
      pointers(`---
name: ${'x'.repeat(101)}
links:
  - label: Site
    url: http://ines.dev
  - url: https://a.dev
pinned: [dana/gitfs, dana/gitfs, nope]
show_achievements: yes please
colour: blue
---
`),
    ).toEqual([
      '/frontmatter/colour',
      '/frontmatter/name',
      '/frontmatter/links/0/url',
      '/frontmatter/links/1/label',
      '/frontmatter/pinned/1',
      '/frontmatter/pinned/2',
      '/frontmatter/show_achievements',
    ])
  })

  test('limits: 6 pinned, 10 links, 16 KB', () => {
    const many = Array.from({ length: 7 }, (_, i) => `a/r${i}`).join(', ')
    expect(pointers(`---\npinned: [${many}]\n---\n`)).toEqual([
      '/frontmatter/pinned',
    ])
    const links = Array.from(
      { length: 11 },
      (_, i) => `  - label: L${i}\n    url: https://x${i}.dev`,
    ).join('\n')
    expect(pointers(`---\nlinks:\n${links}\n---\n`)).toEqual([
      '/frontmatter/links',
    ])
    expect(pointers('a'.repeat(16 * 1024 + 1))).toEqual(['/source'])
  })

  test('markdown: no HTML, no script links, images from uploads or allowed hosts', () => {
    const r = parseProfile(`---
name: X
---
Fine \`<b>\` in code.
<script>alert(1)</script>
[x](javascript:alert(1))
![a](https://evil.example/a.png)
![b](/uploads/upl_123)
`)
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(
      r.errors.map((e) => [e.pointer, e.code, e.message.split(':')[0]]),
    ).toEqual([
      ['/markdown', 'html_not_allowed', 'line 5'],
      ['/markdown', 'unsafe_link', 'line 6'],
      ['/markdown', 'image_host', 'line 7'],
    ])
    expect(imageAllowed('/uploads/upl_123')).toBe(true)
    expect(imageAllowed('http://img.shields.io/x')).toBe(false)
  })

  test('bad YAML names the line', () => {
    const r = parseProfile('---\nname: [unclosed\n---\n')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors[0].pointer).toBe('/frontmatter')
  })

  test('the default file and name/bio edits round-trip', () => {
    const d = defaultProfile({ name: 'Dana Okafor', bio: 'Builds gitfs' })
    const r = parseProfile(d)
    expect(r.ok && r.profile).toMatchObject({
      name: 'Dana Okafor',
      bio: 'Builds gitfs',
    })
    const next = withNameAndBio(good, { name: 'Ines R', bio: 'New bio' })
    const p = parseProfile(next)
    expect(p.ok && p.profile).toMatchObject({
      name: 'Ines R',
      bio: 'New bio',
      status: 'Reviewing changes until Friday',
      pinned: ['dana/gitfs'],
    })
    expect(next).toContain('I work on **gitfs**.')
  })
})
