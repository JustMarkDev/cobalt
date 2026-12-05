export const searchTabs = [
  'repos',
  'code',
  'changes',
  'issues',
  'people',
] as const
export type SearchTab = (typeof searchTabs)[number]
/** The tabs `search.query` answers. */
export type EntityTab = Exclude<SearchTab, 'people' | 'code'>

const typeOf: Record<EntityTab, string> = {
  repos: 'repo',
  changes: 'change',
  issues: 'issue',
}

/** The query as typed, with the tab's type added unless it names one. */
export function withType(q: string, tab: EntityTab) {
  return /(^|\s)(type|is):(repo|change|issue)s?(\s|$)/i.test(q)
    ? q
    : `${q} type:${typeOf[tab]}`
}
