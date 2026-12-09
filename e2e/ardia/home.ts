import { expectations } from './lib'
import type { Smoke } from './lib'

export const home: Smoke = {
  name: 'home',
  path: () => '/',
  script: () => `
${expectations('home', ['Git hosting.', 'Agent native.', 'Copy setup prompt'])}
return { ok: true, url, title, checked: wants };
`,
}
