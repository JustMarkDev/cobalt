import type { GitData } from './git'

const MAX_FILES = 300
const MAX_BYTES = 1_000_000

export async function patchSetFilesFromGit(
  git: GitData,
  full: string,
  sha: string,
  base: string,
): Promise<Array<{
  path: string
  base: string | null
  content: string | null
}> | null> {
  const compared = await git.compare(full, base, sha).catch(() => null)
  const diff = compared
    ? {
        sha: compared.sha,
        base: compared.mergeBase ?? compared.base,
        files: compared.files,
      }
    : await git.diff(full, sha, base).catch(() => null)
  if (!diff || diff.files.length > MAX_FILES) return null
  const text = (bytes: Uint8Array | null) =>
    bytes && bytes.length <= MAX_BYTES && !bytes.includes(0)
      ? new TextDecoder().decode(bytes)
      : null
  const read = (path: string, at: string | null) =>
    at
      ? git
          .blob(full, path, at)
          .then(text)
          .catch(() => null)
      : Promise.resolve(null)
  const files = await Promise.all(
    diff.files.map(async (f) => ({
      path: f.path,
      base: f.state === 'added' ? null : await read(f.path, diff.base),
      content: f.state === 'deleted' ? null : await read(f.path, diff.sha),
    })),
  )
  return files.sort((x, y) => (x.path < y.path ? -1 : 1))
}
