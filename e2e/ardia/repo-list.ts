import { expectations } from './lib'
import type { Smoke } from './lib'

export const repoList: Smoke = {
  name: 'repo-list',
  path: (context) => `/${context.handle}?tab=repositories`,
  script: () => `
${expectations('repo-list', ['Find a repository', 'Repositories', 'Overview'])}
return { ok: true, url, title, checked: wants };
`,
}
