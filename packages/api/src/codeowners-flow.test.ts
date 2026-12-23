import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'

const R = '/repos/dana/gitfs'

const OWNERS = `# who owns what
*.md        @ines
/src/       @hollis
/docs/      someone@example.com
`

async function headOf(h: ReturnType<typeof harness>, ref = 'main') {
  return (await h.call('GET', `${R}/git/commits?ref=${ref}&limit=1`)).json
    .data[0].sha as string
}

async function put(
  h: ReturnType<typeof harness>,
  path: string,
  content: string,
  branch: string,
  from?: string,
) {
  const r = await h.call('POST', `${R}/files`, {
    body: {
      path,
      content,
      message: `Write ${path}`,
      branch,
      ...(from ? { from } : {}),
      base_sha: await headOf(h, from ?? branch),
    },
  })
  expect(r.status).toBe(201)
}

async function requirement(h: ReturnType<typeof harness>, n: number) {
  const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
  return (l.requirements as Array<{ id: string; state: string }>).find(
    (r) => r.id === 'codeowners',
  )
}

describe('CODEOWNERS', () => {
  test('is read from the default branch, with errors by line', async () => {
    const h = harness({ git: gitWith({}) })
    await put(h, '.github/CODEOWNERS', OWNERS, 'main')
    const c = await h.call('GET', `${R}/codeowners`)
    expect(c.status).toBe(200)
    expect(c.json).toMatchObject({
      object: 'codeowners',
      path: '.github/CODEOWNERS',
      rules: [
        { line: 2, pattern: '*.md', owners: ['@ines'] },
        { line: 3, pattern: '/src/', owners: ['@hollis'] },
        { line: 4, pattern: '/docs/', owners: [] },
      ],
      errors: [
        {
          line: 4,
          message:
            'someone@example.com: owners are @handles or @org/team, not email addresses.',
        },
      ],
    })
  })

  test('the owners of what a change touches are asked, and the rule waits for them', async () => {
    const h = harness({ git: gitWith({}) })
    await put(h, '.github/CODEOWNERS', OWNERS, 'main')
    await put(h, 'notes.md', '# Notes\n', 'notes', 'main')
    const made = await h.call('POST', `${R}/changes`, {
      body: { branch: 'notes' },
    })
    expect(made.status).toBe(201)
    const n = made.json.number as number
    expect(made.json.reviewers).toContainEqual(
      expect.objectContaining({
        actor: expect.objectContaining({ handle: 'ines' }),
        state: 'pending',
      }),
    )
    const told = (await asPerson(h, 'ines', 'GET', '/notifications?limit=50'))
      .json.data as Array<{ title: string }>
    expect(told.some((x) => x.title.includes(`#${n}`))).toBe(true)

    // Dry run by default: shown, never blocking.
    expect((await requirement(h, n))?.state).toBe('na')
    expect(
      (
        await h.call('PATCH', `${R}/policy/rules/codeowners`, {
          body: { mode: 'enforce' },
        })
      ).status,
    ).toBe(200)
    expect(await requirement(h, n)).toMatchObject({ state: 'pending' })
    const ok = await asPerson(h, 'ines', 'POST', `${R}/changes/${n}/reviews`, {
      state: 'approved',
    })
    expect(ok.status).toBe(201)
    expect(await requirement(h, n)).toMatchObject({ state: 'pass' })
  })

  test('a change touching nothing owned is not held', async () => {
    const h = harness({ git: gitWith({}) })
    await put(h, '.github/CODEOWNERS', OWNERS, 'main')
    await put(h, 'misc/a.txt', 'a\n', 'misc', 'main')
    const made = await h.call('POST', `${R}/changes`, {
      body: { branch: 'misc' },
    })
    expect(await requirement(h, made.json.number)).toBeUndefined()
  })
})
