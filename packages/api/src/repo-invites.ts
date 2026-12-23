/**
 * Outside collaborators: someone outside the account invited to one
 * repository, with write access once they accept. Invitations last a week.
 */
export const INVITE_TTL_MS = 7 * 86_400_000
export const MAX_PENDING_INVITES = 50

export type RepoInviteRec = {
  id: string
  repo: string
  login: string
  by: string
  created: number
}

export const inviteExpired = (i: RepoInviteRec, now: number) =>
  i.created + INVITE_TTL_MS <= now

export const presentCollaborator = (
  login: string,
  state: 'active' | 'invited',
  extra: { maintainer?: boolean; invite?: RepoInviteRec } = {},
) => ({
  object: 'collaborator' as const,
  login,
  state,
  permission: 'write' as const,
  maintainer: !!extra.maintainer,
  invited_by: extra.invite?.by ?? null,
  invited_at: extra.invite
    ? new Date(extra.invite.created).toISOString()
    : null,
  expires_at: extra.invite
    ? new Date(extra.invite.created + INVITE_TTL_MS).toISOString()
    : null,
})

export const presentRepoInvite = (i: RepoInviteRec, htmlBase: string) => ({
  object: 'repository_invitation' as const,
  id: i.id,
  repo: i.repo,
  invited_by: i.by,
  created_at: new Date(i.created).toISOString(),
  expires_at: new Date(i.created + INVITE_TTL_MS).toISOString(),
  html_url: `${htmlBase}/${i.repo}`,
})
