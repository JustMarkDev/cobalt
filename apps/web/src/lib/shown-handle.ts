const PROVIDER = /@(github|gitlab|codeberg|gitea)$/

export const shownHandle = (handle: string) => handle.replace(PROVIDER, '')

export const providerOf = (handle: string) =>
  (PROVIDER.exec(handle)?.[1] as
    | 'github'
    | 'gitlab'
    | 'codeberg'
    | 'gitea'
    | undefined) ?? null
