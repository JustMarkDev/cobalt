export const SPEC_PREFIX = 'cobalt/queue/'
export const specBranch = (n: number) => `${SPEC_PREFIX}${n}`

export function specNumber(branch: string): number | null {
  if (!branch.startsWith(SPEC_PREFIX)) return null
  const n = Number(branch.slice(SPEC_PREFIX.length))
  return Number.isInteger(n) && n > 0 ? n : null
}
