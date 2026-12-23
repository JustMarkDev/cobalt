import * as React from 'react'

/**
 * Appearance, chosen on this device: the theme (the system's, light or
 * dark) and motion (the system's, or reduced). Kept in localStorage, read
 * before the first paint so the page never flashes the other theme.
 */
const query = '(prefers-color-scheme: dark)'
// The key next-themes (the docs) keeps its choice under, so both agree.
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
    // next-themes listens for this to follow a change made elsewhere.
    window.dispatchEvent(
      new StorageEvent('storage', { key: THEME_KEY, newValue: t }),
    )
  } catch {
    // Private mode: it holds for this page only.
  }
  apply()
  emit()
}

export function setMotionChoice(m: MotionChoice) {
  try {
    if (m === 'system') localStorage.removeItem(MOTION_KEY)
    else localStorage.setItem(MOTION_KEY, m)
  } catch {
    // Private mode: it holds for this page only.
  }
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

/** Whether motion should be reduced: the system says so, or this device does. */
export function prefersLessMotion() {
  return (
    motionChoice() === 'reduce' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
