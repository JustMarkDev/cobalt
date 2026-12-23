export const SUPPORT_EMAIL = 'support@cobaltforge.dev'

/**
 * cobalt's accounts elsewhere. Planned: none exists yet, so each is null
 * and the footer shows only the ones with an address. Fill in `href` when
 * the account is made (docs/product/later.md tracks it).
 */
export const socials: ReadonlyArray<{
  id: 'x' | 'discord' | 'youtube' | 'github'
  label: string
  href: string | null
}> = [
  { id: 'x', label: 'X', href: null },
  { id: 'discord', label: 'Discord', href: null },
  { id: 'youtube', label: 'YouTube', href: null },
  { id: 'github', label: 'GitHub', href: null },
]

export type SocialId = (typeof socials)[number]['id']
