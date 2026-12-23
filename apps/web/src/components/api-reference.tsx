import * as React from 'react'
import type { AnyApiReferenceConfiguration } from '@scalar/api-reference-react'
import '@scalar/api-reference-react/style.css'
import { useIsDark } from '~/lib/theme'

/**
 * Scalar builds its index and sends "Try it" requests from the browser, so the
 * renderer is loaded on the client and never in the server bundle.
 */
const loadScalar = () => import('@scalar/api-reference-react')

const ScalarReference = React.lazy(async () => {
  const { ApiReferenceReact } = await loadScalar()
  return { default: ApiReferenceReact }
})

export function preloadApiReference() {
  if (typeof window === 'undefined') return
  void loadScalar()
  void fetch('/api/v1/openapi.json', { priority: 'low' }).catch(() => undefined)
}

function configuration(dark: boolean): AnyApiReferenceConfiguration {
  return {
    url: '/api/v1/openapi.json',
    darkMode: dark,
    hideDarkModeToggle: true,
    hideClientButton: true,
    showDeveloperTools: 'never',
    telemetry: false,
    withDefaultFonts: false,
    documentDownloadType: 'both',
    defaultHttpClient: { targetKey: 'shell', clientKey: 'curl' },
    authentication: { preferredSecurityScheme: 'bearer' },
    customCss: `
      .scalar-app,
      .scalar-app .dark-mode,
      .scalar-app .light-mode {
        --scalar-font: var(--font-sans);
        --scalar-font-code: var(--font-mono);
        --scalar-radius: 8px;

        --scalar-background-1: var(--background);
        --scalar-background-2: var(--card);
        --scalar-background-3: var(--muted);
        --scalar-background-accent: color-mix(in srgb, var(--brand) 12%, transparent);
        --scalar-color-1: var(--foreground);
        --scalar-color-2: var(--muted-foreground);
        --scalar-color-3: color-mix(in srgb, var(--muted-foreground) 72%, transparent);
        --scalar-color-accent: var(--brand);
        --scalar-border-color: var(--border);

        --scalar-color-green: var(--success);
        --scalar-color-red: var(--danger);
        --scalar-color-yellow: var(--warning);
        --scalar-color-blue: var(--info);
        --scalar-color-orange: var(--chart-3);
        --scalar-color-purple: var(--merged);
        --scalar-color-query: var(--chart-2);

        --scalar-button-1: var(--brand);
        --scalar-button-1-color: var(--brand-foreground);
        --scalar-button-1-hover: color-mix(in srgb, var(--brand) 88%, var(--foreground));

        --scalar-sidebar-background-1: var(--background);
        --scalar-sidebar-color-1: var(--foreground);
        --scalar-sidebar-color-2: var(--muted-foreground);
        --scalar-sidebar-border-color: var(--border);
        --scalar-sidebar-item-hover-background: var(--muted);
        --scalar-sidebar-item-hover-color: var(--foreground);
        --scalar-sidebar-item-active-background: var(--card);
        --scalar-sidebar-color-active: var(--foreground);
        --scalar-sidebar-search-background: var(--background);
        --scalar-sidebar-search-border-color: var(--border);
        --scalar-sidebar-search-color: var(--muted-foreground);
        --scalar-sidebar-indent-border: var(--border);
        --scalar-sidebar-indent-border-hover: var(--border);
        --scalar-sidebar-indent-border-active: var(--border);
      }

      /*
       * Scalar forces code cards to .dark-mode even on a light page. Give those
       * cards the app's light syntax colours so they stay readable on white.
       */
      html.light .scalar-app .dark-mode {
        --scalar-code-keyword: var(--merged);
        --scalar-code-string: var(--info);
        --scalar-code-builtin: var(--info);
        --scalar-code-number: var(--warning);
        --scalar-code-comment: var(--muted-foreground);
        --scalar-code-function: var(--info);
        --scalar-code-parameter: var(--danger);
        --scalar-code-property: var(--foreground);
        --scalar-code-punctuation: var(--muted-foreground);
        --scalar-code-type: var(--merged);
        --scalar-code-addition: var(--success);
        --scalar-code-deletion: var(--danger);
      }
    `,
  }
}

function Loading() {
  return (
    <div className="flex min-h-[calc(100vh-4rem)] items-center justify-center text-sm text-muted-foreground">
      Loading the API reference…
    </div>
  )
}

export function ApiReference() {
  const dark = useIsDark()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])
  if (!mounted) return <Loading />
  return (
    <React.Suspense fallback={<Loading />}>
      <ScalarReference configuration={configuration(dark)} />
    </React.Suspense>
  )
}
