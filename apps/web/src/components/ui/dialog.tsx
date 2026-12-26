import * as React from 'react'
import { Dialog } from '@base-ui/react/dialog'
import {
  CatchBoundary,
  Link,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'
import { XIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import { buttonVariants } from './button'

function Modal({
  open,
  onClose,
  title,
  description,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: React.ReactNode
  wide?: boolean
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="overlay-backdrop fixed inset-0 z-50 bg-black/40" />
        <Dialog.Popup
          className={cn(
            'overlay-popup fixed top-[10vh] left-1/2 z-50 max-h-[80vh] -translate-x-1/2 space-y-4 overflow-y-auto rounded-2xl border bg-popover p-6 floating outline-none',
            wide
              ? 'w-[min(40rem,calc(100vw-2rem))]'
              : 'w-[min(28rem,calc(100vw-2rem))]',
          )}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <Dialog.Title className="text-base font-semibold tracking-tight">
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="text-sm text-muted-foreground">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close
              aria-label="Close"
              className="-mt-2 -mr-2.5 flex size-9 items-center justify-center rounded-lg text-muted-foreground focus-ring hover:bg-muted hover:text-foreground"
            >
              <XIcon className="size-4" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export function Sheet({
  param,
  label,
  description,
  icon,
  children,
}: {
  param: string
  label: string
  description: string
  icon: React.ReactNode
  children: React.ReactNode
}) {
  const search: Record<string, unknown> = useSearch({ strict: false })
  const navigate = useNavigate()
  const open = search[param] === true
  return (
    <>
      <Link
        to="."
        search={(s: Record<string, unknown>) => ({
          ...s,
          [param]: true,
        })}
        className={buttonVariants({ variant: 'outline', size: 'icon' })}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
      >
        {icon}
      </Link>
      <Modal
        open={open}
        onClose={() =>
          void navigate({
            to: '.',
            search: (s: Record<string, unknown>) => ({
              ...s,
              [param]: undefined,
            }),
            replace: true,
          })
        }
        title={label}
        description={description}
        wide
      >
        {open && (
          <CatchBoundary
            getResetKey={() => description}
            errorComponent={({ error }) => (
              <p role="alert" className="text-sm text-danger">
                {label} did not load.{' '}
                {error instanceof Error ? error.message : ''}
              </p>
            )}
          >
            <React.Suspense
              fallback={
                <p className="text-sm text-muted-foreground">Loading…</p>
              }
            >
              {children}
            </React.Suspense>
          </CatchBoundary>
        )}
      </Modal>
    </>
  )
}

export { Modal }
