# Third-party notices

cobalt includes or depends on the components below. Each keeps its own license, which applies to that component and not to cobalt's own code (see `LICENSE`). The dependency table is generated from `package.json` and the installed packages: run `bun scripts/third-party.ts` after dependencies change.

## Vendored code

| Component          | Where                         | License | Notes                                                            |
| ------------------ | ----------------------------- | ------- | ---------------------------------------------------------------- |
| shadcn/ui patterns | `apps/web/src/components/ui/` | MIT     | Components were generated with the shadcn CLI and then restyled. |

## Notices carried by dependencies

- **@pierre/trees** (Apache-2.0) includes code derived from `@headless-tree/core` (MIT). Its `NOTICE.md` is shipped in the package and must be kept when redistributing.
- **@pierre/diffs** (Apache-2.0). Keep its license and any notices when redistributing.
- **Simple Icons** (`simple-icons`, CC0-1.0). The package is public domain, but individual brand icons may be subject to the trademark and usage rules of their owners. See https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md.
- **Inter Tight and Geist Mono** (via `@fontsource-variable`, SIL Open Font License 1.1). Ship the license with the fonts.
- **Heroicons** (MIT).

## Brand names and logos

Names and logos of other companies and products (for example CodeRabbit, Greptile, Blacksmith, T3 Code) are trademarks of their owners. They appear only to identify integrations and imply no endorsement or partnership. Logo files in `apps/web/public/logos/` were taken from the vendors' own websites and have not been licensed to us; replace them with official press-kit assets or get written permission before launch.

## Direct dependencies

| Package                          | Used at runtime | License      |
| -------------------------------- | --------------- | ------------ |
| @base-ui/react                   | yes             | MIT          |
| @convex-dev/better-auth          | yes             | Apache-2.0   |
| @convex-dev/migrations           | yes             | Apache-2.0   |
| @convex-dev/presence             | yes             | Apache-2.0   |
| @convex-dev/react-query          | yes             | Apache-2.0   |
| @env-spec/parser                 | yes             | MIT          |
| @fontsource-variable/geist-mono  | yes             | OFL-1.1      |
| @fontsource-variable/inter-tight | yes             | OFL-1.1      |
| @modelcontextprotocol/server     | yes             | Apache-2.0   |
| @nightmail/sdk                   | yes             | MIT          |
| @noble/hashes                    | yes             | MIT          |
| @phosphor-icons/react            | yes             | MIT          |
| @pierre/diffs                    | yes             | apache-2.0   |
| @pierre/sdk                      | yes             | Apache-2.0   |
| @pierre/trees                    | yes             | apache-2.0   |
| @scalar/api-reference-react      | yes             | MIT          |
| @tanstack/react-query            | yes             | MIT          |
| @tanstack/react-router           | yes             | MIT          |
| @tanstack/react-router-ssr-query | yes             | MIT          |
| @tanstack/react-start            | yes             | MIT          |
| better-auth                      | yes             | MIT          |
| class-variance-authority         | yes             | Apache-2.0   |
| cn                               | yes             | MIT          |
| convex                           | yes             | Apache-2.0   |
| d3-scale                         | yes             | ISC          |
| d3-shape                         | yes             | ISC          |
| diff                             | yes             | BSD-3-Clause |
| effect                           | yes             | MIT          |
| fumadocs-core                    | yes             | MIT          |
| fumadocs-mdx                     | yes             | MIT          |
| fumadocs-ui                      | yes             | MIT          |
| jose                             | yes             | MIT          |
| libsodium-wrappers               | yes             | ISC          |
| matter-js                        | yes             | MIT          |
| motion                           | yes             | MIT          |
| react                            | yes             | MIT          |
| react-dom                        | yes             | MIT          |
| react-markdown                   | yes             | MIT          |
| rehype-raw                       | yes             | MIT          |
| rehype-sanitize                  | yes             | MIT          |
| remark-gfm                       | yes             | MIT          |
| uqr                              | yes             | MIT          |
| yaml                             | yes             | ISC          |
| zod                              | yes             | MIT          |
| @anomaly/tear                    | build only      | MIT          |
| @anthropic-ai/sdk                | build only      | Apache-2.0   |
| @cloudflare/oxlint-config        | build only      | Apache-2.0   |
| @convex-dev/eslint-plugin        | build only      | Apache-2.0   |
| @modelcontextprotocol/client     | build only      | Apache-2.0   |
| @tailwindcss/vite                | build only      | MIT          |
| @types/bun                       | build only      | MIT          |
| @types/d3-scale                  | build only      | MIT          |
| @types/d3-shape                  | build only      | MIT          |
| @types/libsodium-wrappers        | build only      | MIT          |
| @types/matter-js                 | build only      | MIT          |
| @types/mdx                       | build only      | MIT          |
| @types/react                     | build only      | MIT          |
| @types/react-dom                 | build only      | MIT          |
| @typescript/native               | build only      | Apache-2.0   |
| @vitejs/plugin-react             | build only      | MIT          |
| convex-test                      | build only      | Apache-2.0   |
| oxc-transform-react              | build only      | MIT          |
| oxfmt                            | build only      | MIT          |
| railway                          | build only      | MIT          |
| simple-icons                     | build only      | CC0-1.0      |
| tailwindcss                      | build only      | MIT          |
| tla                              | build only      | MIT          |
| typescript                       | build only      | Apache-2.0   |
| varlock                          | build only      | MIT          |
| vite                             | build only      | MIT          |
| vite-plus                        | build only      | MIT          |
