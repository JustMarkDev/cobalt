import * as React from 'react'
import { BookmarkSimpleIcon, TrashIcon } from '@phosphor-icons/react'
import { Button } from '~/components/ui/button'
import { Select, SelectItem } from '~/components/ui/select'
import { useMe } from '~/lib/auth/accounts'
import { useOpMaybe, useWrite } from '~/lib/forge'

type Query = Record<string, string>

const same = (a: Query, b: Query) => {
  const ka = Object.keys(a).filter((k) => a[k])
  const kb = Object.keys(b).filter((k) => b[k])
  return ka.length === kb.length && ka.every((k) => a[k] === b[k])
}

/**
 * Named filters kept on your account: pick one to apply it, save the
 * filters shown now under a name, delete one you no longer use.
 */
export function SavedViews({
  scope,
  repo,
  current,
  onApply,
}: {
  scope: 'issues' | 'work'
  repo?: string
  /** The filters shown now, as the list takes them. */
  current: Query
  onApply: (q: Query) => void
}) {
  const me = useMe()
  const write = useWrite()
  const views =
    useOpMaybe('views.list', { scope, ...(repo ? { repo } : {}) }, Boolean(me))
      ?.data ?? []
  const [naming, setNaming] = React.useState(false)
  const [name, setName] = React.useState('')
  const [error, setError] = React.useState('')
  if (!me) return null
  const active = views.find((v) => same(v.query, current))
  const hasFilters = Object.values(current).some(Boolean)

  const save = async () => {
    const query = Object.fromEntries(
      Object.entries(current).filter(([, v]) => v),
    )
    const r = await write('views.create', {
      body: { scope, ...(repo ? { repo } : {}), name, query },
    })
    if (r.error) return setError(r.error.message)
    setNaming(false)
    setName('')
    setError('')
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {views.length > 0 && (
        <Select
          aria-label="Saved views"
          value={active?.id ?? ''}
          onValueChange={(id) => {
            const v = views.find((x) => x.id === id)
            if (v) onApply(v.query)
          }}
          className="w-44"
        >
          <SelectItem value="" disabled>
            Saved views
          </SelectItem>
          {views.map((v) => (
            <SelectItem key={v.id} value={v.id}>
              {v.name}
            </SelectItem>
          ))}
        </Select>
      )}
      {active && (
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Delete the view ${active.name}`}
          onClick={() =>
            void write('views.delete', { id: active.id }).then((r) =>
              setError(r.error?.message ?? ''),
            )
          }
        >
          <TrashIcon className="size-4" />
        </Button>
      )}
      {!active && hasFilters && !naming && (
        <Button variant="ghost" size="sm" onClick={() => setNaming(true)}>
          <BookmarkSimpleIcon className="size-4" />
          Save view
        </Button>
      )}
      {naming && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) void save()
          }}
        >
          <input
            aria-label="View name"
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder="Name this view"
            className="h-8 w-44 rounded-lg border bg-background px-2 text-sm focus-ring"
          />
          <Button size="sm" type="submit" disabled={!name.trim()}>
            Save
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => setNaming(false)}
          >
            Cancel
          </Button>
        </form>
      )}
      {error && <span className="text-sm text-danger">{error}</span>}
    </div>
  )
}
