import { describe, expect, test } from 'bun:test'
import { isTemplatePath, parseTemplate } from './issue-templates'

describe('issue templates', () => {
  test('reads front matter in its common shapes', () => {
    const t = parseTemplate(
      '.github/ISSUE_TEMPLATE/bug.md',
      [
        '---',
        'name: Bug report',
        "about: 'Something is broken'",
        'title: "[bug] "',
        'labels: bug, needs triage',
        'assignees:',
        '  - dana',
        '  - "ines"',
        '---',
        '',
        '## What happened',
        '',
      ].join('\n'),
    )
    expect(t).toEqual({
      path: '.github/ISSUE_TEMPLATE/bug.md',
      name: 'Bug report',
      about: 'Something is broken',
      title: '[bug] ',
      labels: ['bug', 'needs triage'],
      assignees: ['dana', 'ines'],
      body: '## What happened\n',
    })
    expect(
      parseTemplate(
        '.cobalt/ISSUE_TEMPLATE/x.md',
        '---\nlabels: [a, "b"]\n---\nBody',
      ).labels,
    ).toEqual(['a', 'b'])
  })

  test('a file without front matter is all body, named after the file', () => {
    const t = parseTemplate('.github/ISSUE_TEMPLATE/feature.md', 'Describe it.')
    expect(t).toMatchObject({
      name: 'feature',
      body: 'Describe it.',
      labels: [],
    })
  })

  test('only markdown directly in the template folders', () => {
    expect(isTemplatePath('.github/ISSUE_TEMPLATE/bug.md')).toBe(true)
    expect(isTemplatePath('.cobalt/ISSUE_TEMPLATE/Feature.MD')).toBe(true)
    expect(isTemplatePath('.github/ISSUE_TEMPLATE/config.yml')).toBe(false)
    expect(isTemplatePath('.github/ISSUE_TEMPLATE/sub/bug.md')).toBe(false)
    expect(isTemplatePath('docs/ISSUE_TEMPLATE/bug.md')).toBe(false)
  })
})

describe('issues.templates', () => {
  test('lists markdown templates from the default branch', async () => {
    const { gitWith, harness } = await import('./testing')
    const git = gitWith({})
    const h = harness({ git })
    const head = (await h.call('GET', '/repos/dana/gitfs/git/commits?limit=1'))
      .json.data[0].sha
    await h.call('POST', '/repos/dana/gitfs/files', {
      body: {
        path: '.github/ISSUE_TEMPLATE/bug.md',
        content: '---\nname: Bug\nlabels: bug\n---\nSteps:\n',
        message: 'Add a bug template',
        branch: 'main',
        base_sha: head,
      },
    })
    const r = await h.call('GET', '/repos/dana/gitfs/issue-templates')
    expect(r.status).toBe(200)
    expect(r.json.data).toEqual([
      {
        object: 'issue_template',
        path: '.github/ISSUE_TEMPLATE/bug.md',
        name: 'Bug',
        about: '',
        title: '',
        labels: ['bug'],
        assignees: [],
        body: 'Steps:\n',
      },
    ])
  })
})
