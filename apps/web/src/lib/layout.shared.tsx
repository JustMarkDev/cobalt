import { CodeIcon, HouseIcon } from '@phosphor-icons/react'
import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared'
import { Wordmark } from '~/components/brace'

export function baseOptions(): BaseLayoutProps {
  return {
    nav: {
      title: (
        <span className="-my-1.5 inline-flex items-center py-1.5 text-[19px]">
          <Wordmark />
        </span>
      ),
      url: '/',
    },
    themeSwitch: { enabled: false },
    links: [
      { text: 'Home', url: '/', icon: <HouseIcon /> },
      { text: 'API reference', url: '/api/openapi', icon: <CodeIcon /> },
    ],
  }
}
