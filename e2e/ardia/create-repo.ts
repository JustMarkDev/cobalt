import { expectations } from './lib'
import type { Smoke } from './lib'

export const createRepo: Smoke = {
  name: 'create-repo',
  path: () => '/new',
  script: (context) => `
${expectations('create-repo', ['New repository', 'Repository name', 'Create repository'])}
if (!${context.create})
  return { ok: true, created: false, url, title, checked: wants };

const name = ${JSON.stringify(context.createName)};
await page.fill('input[aria-invalid]', name);
await page.click('text=Create repository');
await page.wait({ text: ' is ready' });

const after = await page.text();
if (!after.includes(name + ' is ready'))
  throw new Error('create-repo: ' + name + ' was not created; the page says: ' + after.slice(0, 500));
return { ok: true, created: true, name, url: await page.url(), checked: wants };
`,
}
