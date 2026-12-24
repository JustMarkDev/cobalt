import * as React from 'react'

const query = '(prefers-color-scheme: dark)'
const THEME_KEY = 'theme'
const MOTION_KEY = 'cb-motion'

export type ThemeChoice = 'system' | 'light' | 'dark'
export type MotionChoice = 'system' | 'reduce'

export const themeInitScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');var d=t==='dark'||(t!=='light'&&matchMedia('${query}').matches);var e=document.documentElement;e.classList.toggle('dark',d);e.classList.toggle('reduce-motion',localStorage.getItem('${MOTION_KEY}')==='reduce')}catch(e){}})()`

const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

function read<T extends string>(
  key: string,
  fallback: T,
  allowed: Array<T>,
): T {
  try {
    const v = localStorage.getItem(key) as T | null
    return v && allowed.includes(v) ? v : fallback
  } catch {
    return fallback
  }
}

export const themeChoice = () =>
  read<ThemeChoice>(THEME_KEY, 'system', ['system', 'light', 'dark'])
export const motionChoice = () =>
  read<MotionChoice>(MOTION_KEY, 'system', ['system', 'reduce'])

const isDarkNow = () => {
  const t = themeChoice()
  return t === 'dark' || (t === 'system' && matchMedia(query).matches)
}

function apply() {
  const e = document.documentElement
  e.classList.toggle('dark', isDarkNow())
  e.classList.toggle('reduce-motion', motionChoice() === 'reduce')
}

function subscribe(cb: () => void) {
  const mq = matchMedia(query)
  const onChange = () => {
    apply()
    cb()
  }
  mq.addEventListener('change', onChange)
  listeners.add(cb)
  return () => {
    mq.removeEventListener('change', onChange)
    listeners.delete(cb)
  }
}

export function useIsDark(): boolean {
  return React.useSyncExternalStore(subscribe, isDarkNow, () => true)
}

export function setThemeChoice(t: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, t)
    window.dispatchEvent(
      new StorageEvent('storage', { key: THEME_KEY, newValue: t }),
    )
  } catch {}
  apply()
  emit()
}

export function setMotionChoice(m: MotionChoice) {
  try {
    if (m === 'system') localStorage.removeItem(MOTION_KEY)
    else localStorage.setItem(MOTION_KEY, m)
  } catch {}
  apply()
  emit()
}

export function useAppearance() {
  const theme = React.useSyncExternalStore(
    subscribe,
    themeChoice,
    () => 'system' as const,
  )
  const motion = React.useSyncExternalStore(
    subscribe,
    motionChoice,
    () => 'system' as const,
  )
  return { theme, motion }
}

export function prefersLessMotion() {
  return (
    motionChoice() === 'reduce' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
