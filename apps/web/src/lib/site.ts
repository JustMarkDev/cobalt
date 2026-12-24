export const SUPPORT_EMAIL = 'support@cobaltforge.dev'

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
