import { expectations } from './lib'
import type { Smoke } from './lib'

export const repoList: Smoke = {
  name: 'repo-list',
  path: (context) => `/${context.handle}?tab=repositories`,
  script: () => `
await page.wait({ text: 'Repositories (' });
${expectations('repo-list', ['Repositories (', 'Contributions', 'Recent activity'])}
return { ok: true, url, title, checked: wants };
`,
}
