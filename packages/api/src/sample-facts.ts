export function sampleCommitFacts(sha: string) {
  const n = parseInt(sha.slice(0, 6), 16) || 0
  return {
    change: n % 9 < 5 ? 100 + ((n >>> 4) % 120) : null,
    checks: n % 17 === 0 ? ('fail' as const) : ('pass' as const),
  }
}
