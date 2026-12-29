import { LiveForge } from '~/lib/live'
import { ConvexSignIn } from '~/lib/forge'
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouterState,
} from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'
import { IconContext } from '@phosphor-icons/react'
import * as React from 'react'
import type { QueryClient } from '@tanstack/react-query'
import type { ConvexQueryClient } from '@convex-dev/react-query'
import { SiteFooter, SiteHeader } from '~/components/forge/chrome'
import { VerifyEmailBanner } from '~/components/forge/verify-email-banner'
import { NotFoundPage } from '~/components/forge/not-found'
import {
  MotionProvider,
  PageTransition,
  RouteProgress,
} from '~/components/motion'
import { SessionSync } from '~/lib/auth/accounts'
import { convexToken } from '~/lib/auth/token'
import { themeInitScript } from '~/lib/theme'
import appCss from '~/styles/app.css?url'

export const Route = createRootRouteWithContext<{
  queryClient: QueryClient
  convexQueryClient: ConvexQueryClient
}>()({
  beforeLoad: async ({ context }) => {
    const server = context.convexQueryClient.serverHttpClient
    if (!server) return
    const token = await convexToken()
    if (token) server.setAuth(token)
  },
  head: () => ({
    meta: [
      {
        charSet: 'utf-8',
      },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1',
      },
      {
        title: 'cobalt',
      },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      {
        rel: 'apple-touch-icon',
        sizes: '180x180',
        href: '/apple-touch-icon.png',
      },
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '32x32',
        href: '/favicon-32x32.png',
      },
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '16x16',
        href: '/favicon-16x16.png',
      },
      { rel: 'manifest', href: '/site.webmanifest' },
      { rel: 'icon', href: '/favicon.ico' },
    ],
  }),
  notFoundComponent: () => <NotFoundPage />,
  component: RootComponent,
})

function RootComponent() {
  return (
    <RootDocument>
      <ConvexSignIn />
      <LiveForge />
      <Outlet />
    </RootDocument>
  )
}

const iconDefaults = { 'aria-hidden': true } as React.ComponentProps<
  typeof IconContext.Provider
>['value']

function RootDocument({ children }: { children: React.ReactNode }) {
  const docs = useRouterState({
    select: (s) => s.location.pathname.startsWith('/docs'),
  })
  const bare = useRouterState({
    select: (s) =>
      [
        '/sign-in',
        '/sign-up',
        '/forgot-password',
        '/reset-password',
        '/welcome',
        '/check-email',
      ].includes(s.location.pathname),
  })
  const wide = useRouterState({
    select: (s) =>
      s.location.pathname === '/' || s.location.pathname === '/api/openapi',
  })
  const routeId = useRouterState({ select: (s) => s.matches.at(-1)?.routeId })
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: light)"
          content="#f6f7fb"
        />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: dark)"
          content="#03050c"
        />
        <HeadContent />
      </head>
      <body className="flex min-h-dvh flex-col">
        {!docs && (
          <a href="#main" className="skip-link">
            Skip to content
          </a>
        )}
        <RootProvider
          theme={{ defaultTheme: 'system', enableSystem: true }}
          search={{ enabled: docs }}
        >
          <IconContext.Provider value={iconDefaults}>
            <MotionProvider>
              <RouteProgress />
              <SessionSync />
              {docs ? (
                children
              ) : bare ? (
                <main id="main" tabIndex={-1} className="flex-1 outline-none">
                  <PageTransition trigger={routeId}>{children}</PageTransition>
                </main>
              ) : (
                <>
                  <SiteHeader />
                  <VerifyEmailBanner />
                  <main
                    id="main"
                    tabIndex={-1}
                    className={
                      wide
                        ? 'w-full flex-1 outline-none'
                        : 'mx-auto w-full max-w-6xl flex-1 px-6 py-8 outline-none'
                    }
                  >
                    <PageTransition trigger={routeId}>
                      {children}
                    </PageTransition>
                  </main>
                  <SiteFooter
                    compact={/^\/(\$handle|work|inbox|dashboard|settings|new|search)/.test(
                      routeId ?? '',
                    )}
                  />
                </>
              )}
            </MotionProvider>
          </IconContext.Provider>
        </RootProvider>
        <Scripts />
      </body>
    </html>
  )
}
