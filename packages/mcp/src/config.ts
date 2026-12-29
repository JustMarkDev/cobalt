const defaults = {
  host: 'https://cobaltforge.dev',
  api: '',
  account: '',
  'handoff.to': 't3',
  'handoff.provider': '',
  'handoff.model': '',
  'handoff.effort': '',
  'change.base': 'main',
  'change.draft': 'false',
} as const

export type Key = keyof typeof defaults

export const resolve = (key: Key): string =>
  process.env[`CB_${key.toUpperCase().replace('.', '_')}`] ?? defaults[key]
