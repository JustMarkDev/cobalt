import { describe, expect, test } from 'bun:test'
import { api } from '../../../convex/_generated/api'
import { sampleTokens } from './sample'
import { harness, onConvex } from './testing'

describe('repository insights', () => {
  test('history by week, patch sets by declared model, downloads, counts', async () => {
    const h = harness()
    const r = (await h.call('GET', '/repos/dana/gitfs/insights')).json
    expect(r.object).toBe('repo_insights')
    expect(r.commits.total).toBeGreaterThan(0)
    expect(r.commits.by_week).toHaveLength(26)
    expect(r.commits.by_model[0].model).toBeNull()
    await h.call('POST', '/repos/dana/gitfs/changes', {
      body: { branch: 'by-model' },
      headers: { 'cb-model': 'Claude Opus 5.5' },
    })
    const after = (await h.call('GET', '/repos/dana/gitfs/insights')).json
    expect(after.commits.by_model).toContainEqual({
      model: 'Claude Opus 5.5',
      count: 1,
    })
    expect(r.contributors).toBeGreaterThan(1)
    expect(r.downloads.daily).toHaveLength(30)
    expect(r.issues.open).toBe(2)
  })

  test('a download shows up in today', async () => {
    const h = harness()
    const before = (await h.call('GET', '/repos/dana/notes/insights')).json
    expect(before.downloads.total).toBe(0)
    const g = (await h.call('GET', '/repos/dana/gitfs/insights')).json
    const tag = 'v0.9.0'
    const rel = (await h.call('GET', `/repos/dana/gitfs/releases/${tag}`)).json
    await h.call(
      'POST',
      `/repos/dana/gitfs/releases/${tag}/assets/${rel.assets[0].name}/download`,
    )
    const after = (await h.call('GET', '/repos/dana/gitfs/insights')).json
    expect(after.downloads.daily.at(-1)).toBe(g.downloads.daily.at(-1) + 1)
  })
})

describe('the dashboard', () => {
  test('what needs you, what is moving, your repositories', async () => {
    const h = harness()
    const d = (await h.call('GET', '/dashboard')).json
    expect(d).toMatchObject({
      object: 'dashboard',
      account: 'dana',
      empty: false,
    })
    expect(d.repos.map((r: { repo: string }) => r.repo)).toContain('dana/gitfs')
    const kinds = new Set(
      d.needs_you.map((n: { severity: string }) => n.severity),
    )
    expect(kinds.has('review')).toBe(true)
    expect(d.in_progress.length).toBeGreaterThan(0)
    expect(d.storage.used_bytes).toBeGreaterThan(0)
    expect(d.contributions.daily).toHaveLength(28)
  })

  test('an agent change shows its latest patch set and who made it', async () => {
    const h = harness()
    const agent = (tool: string, model: string) => ({
      'cb-tool': tool,
      'cb-model': model,
    })
    const C = '/repos/dana/gitfs/changes'
    const opened = await h.call('POST', C, {
      body: { branch: 'many-sets' },
      headers: agent('T3 Code', 'Claude Opus 5.5'),
    })
    expect(opened.status).toBe(201)
    const { number } = opened.json
    for (let n = 2; n <= 12; n++) {
      const pushed = await h.call('POST', `${C}/${number}/patch-sets`, {
        body: { sha: n.toString(16).padStart(40, 'a') },
        headers:
          n === 12
            ? agent('Claude Code', 'Claude Sonnet 5.6')
            : agent('T3 Code', 'Claude Opus 5.5'),
      })
      expect(pushed.status).toBe(201)
    }
    const d = (await h.call('GET', '/dashboard')).json
    const shown = d.in_progress.find((x: { path: string }) =>
      x.path.endsWith(`/changes?n=${number}`),
    )
    expect(shown.detail).toBe(
      'dana via Claude Code · Claude Sonnet 5.6, patch set 12',
    )
    if (!onConvex) return
    const tag = 'v0.9.0'
    const release = `/repos/dana/gitfs/releases/${tag}`
    const asset = (await h.call('GET', release)).json.assets[0].name
    await h.call('POST', `${release}/assets/${asset}/download`)
    const port = h.api.port as unknown as {
      asPerson: (
        kind: 'query',
        ref: unknown,
        args: unknown,
        handle: string,
      ) => Promise<string>
    }
    const facts = JSON.parse(
      await port.asPerson(
        'query',
        api.forge.insights.dashboardFacts,
        { at: h.now() },
        'dana',
      ),
    )
    const repo = facts.owned.find(
      (r: { repo: string }) => r.repo === 'dana/gitfs',
    )
    expect(
      repo.agentChanges.find((c: { number: number }) => c.number === number),
    ).toMatchObject({
      patchSets: 12,
      via: { tool: 'Claude Code', model: 'Claude Sonnet 5.6' },
    })
    expect(repo.size).toBe(224_604_978)
    expect(facts.downloads.total).toBe(60_951)
  })

  test('an assigned issue needs you', async () => {
    const h = harness()
    await h.call('PATCH', '/repos/dana/gitfs/issues/209', {
      body: { assignees: ['hollis'] },
    })
    const d = (
      await h.call('GET', '/dashboard', { token: sampleTokens.hollis })
    ).json
    expect(
      d.needs_you.some(
        (n: { severity: string; title: string }) =>
          n.severity === 'assigned' && n.title.startsWith('#209'),
      ),
    ).toBe(true)
  })

  test('for an organization you belong to, not one you do not', async () => {
    const h = harness()
    const org = (await h.call('GET', '/dashboard?account=northwind')).json
    expect(org.account).toBe('northwind')
    expect(org.repos.map((r: { repo: string }) => r.repo)).toEqual([
      'northwind/relay',
    ])
    expect(
      (
        await h.call('GET', '/dashboard?account=northwind', {
          token: sampleTokens.stranger,
        })
      ).status,
    ).toBe(404)
  })

  test('needs you to be signed in', async () => {
    const h = harness()
    expect((await h.call('GET', '/dashboard', { token: null })).status).toBe(
      401,
    )
  })
})
