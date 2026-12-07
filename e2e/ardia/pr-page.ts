import { expectations } from './lib'
import type { Smoke } from './lib'

export const prPage: Smoke = {
  name: 'pr-page',
  path: (context) =>
    `/${context.handle}/${context.repo}/changes?n=${context.pr}`,
  script: (context) => `
${expectations('pr-page', ['All changes', 'Summary', 'Discussion', `#${context.pr}`])}
return { ok: true, url, title, checked: wants };
`,
}
