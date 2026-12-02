export const searchTabs = ['repos', 'changes', 'issues', 'people'] as const
export type SearchTab = (typeof searchTabs)[number]

const typeOf: Record<Exclude<SearchTab, 'people'>, string> = {
  repos: 'repo',
  changes: 'change',
  issues: 'issue',
}

/** The query as typed, with the tab's type added unless it names one. */
export function withType(q: string, tab: Exclude<SearchTab, 'people'>) {
  return /(^|\s)(type|is):(repo|change|issue)s?(\s|$)/i.test(q)
    ? q
    : `${q} type:${typeOf[tab]}`
}
