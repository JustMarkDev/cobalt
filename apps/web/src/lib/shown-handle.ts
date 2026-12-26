const PROVIDER = /@(github|gitlab|codeberg|gitea)$/

export const shownHandle = (handle: string) => handle.replace(PROVIDER, '')
