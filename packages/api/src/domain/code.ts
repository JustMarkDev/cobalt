import { passes, rankHits, scoreOf } from '../code-search'
import { DomainPeople } from './people'
import type {
  CodeDoc,
  CodeHit,
  CodeIndexState,
  CodeQuery,
} from '../code-search'
import type { RepoRec, Viewer } from './records'

type Indexed = { state: CodeIndexState; files: Map<string, CodeDoc> }

/** Code search, kept in memory: indexed from git when someone searches. */
export abstract class DomainCode extends DomainPeople {
  readonly codeIndexOnSearch = true
  private code = new Map<string, Indexed>()

  private resolveSystem(full: string): RepoRec {
    const r = this.repos.get(full) ?? this.byLower(full.toLowerCase())
    if (!r) throw new Error(`No repository ${full}.`)
    return r
  }

  private indexed(repo: RepoRec): Indexed {
    let x = this.code.get(repo.id)
    if (!x) {
      x = {
        state: {
          branch: repo.defaultBranch,
          sha: null,
          files: 0,
          updated: null,
          wanted: true,
        },
        files: new Map(),
      }
      this.code.set(repo.id, x)
    }
    return x
  }

  async codeIndexState(full: string) {
    return { ...this.indexed(this.resolveSystem(full)).state }
  }

  async repoSettings(full: string) {
    const r = this.resolveSystem(full)
    return {
      dependencyLookups: r.dependencyLookups !== false,
      deleteBranchOnLand: !!r.deleteBranchOnLand,
    }
  }

  async codeIndexPaths(full: string, after: string | null) {
    const paths = [...this.indexed(this.resolveSystem(full)).files.keys()]
      .sort()
      .filter((p) => after === null || p > after)
    return { paths, next: null }
  }

  async putCodeIndex(
    full: string,
    o: {
      docs: Array<CodeDoc>
      removed: Array<string>
      done: { sha: string; branch: string; files: number } | null
    },
  ) {
    const x = this.indexed(this.resolveSystem(full))
    for (const p of o.removed) x.files.delete(p)
    for (const d of o.docs) x.files.set(d.path, d)
    if (o.done)
      x.state = {
        branch: o.done.branch,
        sha: o.done.sha,
        files: o.done.files,
        updated: this.now(),
        wanted: false,
      }
  }

  /** Every repository: nothing pushes here, so each search checks each tip. */
  async codeIndexPending(limit: number) {
    return [...this.repos.values()]
      .slice(0, limit)
      .map((r) => `${r.owner}/${r.name}`)
  }

  async getCodeIndex(owner: string, name: string, p: Viewer) {
    return { ...this.indexed(this.resolve(owner, name, p, 'read')).state }
  }

  async wantCodeIndex(owner: string, name: string, p: Viewer, dry: boolean) {
    const x = this.indexed(this.resolve(owner, name, p, 'write'))
    if (!dry) x.state.wanted = true
    return { ...x.state, wanted: true }
  }

  async searchCode(q: CodeQuery, p: Viewer, limit: number) {
    if (!q.terms.length && !q.grams.length) return []
    const hits: Array<CodeHit> = []
    for (const repo of this.repos.values()) {
      if (!this.canRead(repo, p)) continue
      const x = this.code.get(repo.id)
      if (!x) continue
      const full = `${repo.owner}/${repo.name}`
      for (const doc of x.files.values()) {
        if (!passes(q, full, doc)) continue
        hits.push({
          repo: full,
          sha: x.state.sha,
          branch: x.state.branch,
          doc: { ...doc, tokens: '', grams: undefined },
          score: scoreOf(q, doc),
          updated: repo.updated,
        })
      }
    }
    return rankHits(hits).slice(0, limit)
  }
}
