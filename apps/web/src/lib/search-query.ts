export const searchTabs = [
  'repos',
  'code',
  'changes',
  'issues',
  'people',
] as const
export type SearchTab = (typeof searchTabs)[number]
export type EntityTab = Exclude<SearchTab, 'people' | 'code'>

const typeOf: Record<EntityTab, string> = {
  repos: 'repo',
  changes: 'change',
  issues: 'issue',
}

export function withType(q: string, tab: EntityTab) {
  return /(^|\s)(type|is):(repo|change|issue)s?(\s|$)/i.test(q)
    ? q
    : `${q} type:${typeOf[tab]}`
}
