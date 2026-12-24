import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import { fileURLToPath } from 'node:url'
import { defineConfig, lazyPlugins, loadEnv } from 'vite-plus'
import { fumadocsMdx } from 'fumadocs-mdx/vite'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  for (const dir of ['../..', '.'])
    for (const [k, v] of Object.entries(loadEnv(mode, dir, '')))
      process.env[k] ??= v
  return {
    envDir: '../..',
    server: {
      port: 3000,
    },
    resolve: {
      alias: {
        '~': fileURLToPath(new URL('./src', import.meta.url)),
      },
      dedupe: ['react', 'react-dom'],
    },
    ssr: {
      noExternal: ['@convex-dev/better-auth'],
    },
    build: {
      chunkSizeWarningLimit: 800,
      rolldownOptions: {
        experimental: { lazyBarrel: true },
        onLog(level, log, defaultHandler) {
          if (
            log.message.includes('"node:fs/promises" has been externalized') &&
            log.message.includes('fumadocs-mdx/dist/runtime/server.js')
          )
            return
          defaultHandler(level, log)
        },
        output: {
          codeSplitting: {
            groups: [{ name: 'icons', test: /[\\/]@phosphor-icons[\\/]/ }],
          },
        },
      },
    },
    plugins: lazyPlugins(() => [
      fumadocsMdx(),
      tailwindcss(),
      tanstackStart(),
      viteReact({ compiler: true }),
    ]),
  }
})
