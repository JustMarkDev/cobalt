import * as React from 'react'
import { cn } from 'cn'
import { prefersLessMotion } from '~/lib/theme'

/** Brace is the mascot: a sphere of cobalt still hot from the forge. She
 * is the o of the wordmark and, alone, the app icon. She never leaves her
 * place: only her face, her heat and her shape change. */

const R = 50
const INK = '#0B1640'
const HOT = '#FF5A1F'

export type Temp = 'white' | 'hot' | 'warm' | 'cold'
export type Mood =
  | 'happy'
  | 'joy'
  | 'surprised'
  | 'annoyed'
  | 'angry'
  | 'drowsy'
  | 'sleepy'

const TEMPS: Record<Temp, Array<[number, string]>> = {
  white: [
    [0, '#FFF8E1'],
    [0.28, '#FFC23C'],
    [0.56, HOT],
    [0.88, '#0047AB'],
    [1, '#00307A'],
  ],
  hot: [
    [0, '#FFE7A0'],
    [0.2, '#FFC23C'],
    [0.46, HOT],
    [0.82, '#0047AB'],
    [1, '#00307A'],
  ],
  warm: [
    [0, '#FFC23C'],
    [0.13, HOT],
    [0.36, '#D2452A'],
    [0.66, '#2E5BFF'],
    [1, '#00307A'],
  ],
  cold: [
    [0, '#D3DDFF'],
    [0.22, '#8FA8FF'],
    [0.5, '#2E5BFF'],
    [0.84, '#0047AB'],
    [1, '#001F5C'],
  ],
}

export function Orb({ id, temp }: { id: string; temp: Temp }) {
  return (
    <>
      <defs>
        <radialGradient id={`${id}b`} cx=".4" cy=".36" r=".7">
          {TEMPS[temp].map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </radialGradient>
        <radialGradient id={`${id}r`}>
          <stop offset=".68" stopColor="#001A4D" stopOpacity="0" />
          <stop
            offset="1"
            stopColor="#001A4D"
            stopOpacity={temp === 'cold' ? 0.5 : 0.4}
          />
        </radialGradient>
      </defs>
      <circle r={R} fill={`url(#${id}b)`} />
      <circle r={R} fill={`url(#${id}r)`} />
      <ellipse
        cx="-17"
        cy="-21"
        rx="12"
        ry="6.5"
        fill="#fff"
        opacity={temp === 'cold' ? 0.65 : 0.5}
        transform="rotate(-35 -17 -21)"
      />
      <circle cx="-5" cy="-28" r="2" fill="#fff" opacity=".7" />
    </>
  )
}

const line = {
  fill: 'none',
  stroke: INK,
  strokeWidth: 3.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

function Eyes({
  scale = 1,
  blink = true,
}: {
  scale?: number
  blink?: boolean
}) {
  return (
    <>
      {[-15, 15].map((x) => (
        <ellipse
          key={x}
          cx={x}
          cy="3"
          rx={5 * scale}
          ry={7.75 * scale}
          fill={INK}
          className={blink ? 'brace-blink' : undefined}
        />
      ))}
      {!blink &&
        [-15, 15].map((x) => (
          <circle
            key={x}
            cx={x + 1.8 * scale}
            cy={3 - 3.3 * scale}
            r={1.9 * scale}
            fill="#fff"
          />
        ))}
    </>
  )
}

/** The eyes that can look around (`useFollow` moves them), and the rest of
 * the face. */
function Face({ mood }: { mood: Mood }) {
  const look = (children: React.ReactNode) => (
    <g className="brace-look">{children}</g>
  )
  switch (mood) {
    case 'joy':
      return (
        <>
          <path d="M-22 4.5Q-15 -6 -8 4.5M8 4.5Q15 -6 22 4.5" {...line} />
          <path d="M-8.5 14Q0 29 8.5 14Z" fill={INK} />
        </>
      )
    case 'surprised':
      return (
        <>
          {look(<Eyes scale={1.3} blink={false} />)}
          <ellipse cx="0" cy="19.5" rx="3.5" ry="4.5" fill={INK} />
        </>
      )
    case 'annoyed':
      return (
        <>
          <path
            d="M-21 3A6 7.75 0 0 0 -9 3ZM9 3A6 7.75 0 0 0 21 3Z"
            fill={INK}
          />
          <path
            d="M-22.5 3H-7.5M7.5 3H22.5M-21.5 -12L-8.5 -9M8.5 -9L21.5 -12M-5 18H5"
            {...line}
          />
        </>
      )
    case 'angry':
      return (
        <>
          {look(<Eyes />)}
          <path
            d="M-21.5 -14L-8.5 -7M8.5 -7L21.5 -14M-7 21Q0 15 7 21"
            {...line}
          />
        </>
      )
    case 'drowsy':
      return (
        <>
          <path
            d="M-20.5 3A5.5 6.5 0 0 0 -9.5 3ZM9.5 3A5.5 6.5 0 0 0 20.5 3Z"
            fill={INK}
          />
          <path d="M-22 3H-8M8 3H22M-5 17.5Q0 20.5 5 17.5" {...line} />
        </>
      )
    case 'sleepy':
      return (
        <>
          <path d="M-22 3Q-15 10 -8 3M8 3Q15 10 22 3" {...line} />
          <circle cx="0" cy="19" r="2.2" fill={INK} />
        </>
      )
    default:
      return (
        <>
          {look(<Eyes />)}
          <path d="M-7.5 16Q0 23 7.5 16" {...line} />
        </>
      )
  }
}

/** Changes from one face to the next with a short cross-fade; slower when
 * she is falling asleep or waking up. */
export function FaceSwap({ mood }: { mood: Mood }) {
  const [faces, setFaces] = React.useState([{ mood, key: 0 }])
  const next = React.useRef(1)
  React.useEffect(() => {
    setFaces((all) =>
      all.at(-1)?.mood === mood
        ? all
        : [...all.slice(-1), { mood, key: next.current++ }],
    )
  }, [mood])
  const slow = faces.some((f) => f.mood === 'sleepy' || f.mood === 'drowsy')
  const ms = slow ? 750 : 220
  React.useEffect(() => {
    if (faces.length < 2) return
    const t = setTimeout(() => setFaces((all) => all.slice(-1)), ms)
    return () => clearTimeout(t)
  }, [faces, ms])
  return faces.map((f, i) => (
    <g
      key={f.key}
      className={
        faces.length < 2
          ? undefined
          : i === faces.length - 1
            ? 'brace-face-in'
            : 'brace-face-out'
      }
      style={{ '--brace-swap': `${ms}ms` } as React.CSSProperties}
    >
      <Face mood={f.mood} />
    </g>
  ))
}

/** Moves the eyes towards the pointer, a few units at most. The offset is
 * a CSS variable on the SVG, so a face that replaces another keeps it. */
export function useFollow(
  svg: React.RefObject<SVGSVGElement | null>,
  on: boolean,
) {
  React.useEffect(() => {
    if (!on || prefersLessMotion()) return
    let frame = 0
    let x = 0
    let y = 0
    const paint = () => {
      frame = 0
      const el = svg.current
      if (!el) return
      const box = el.getBoundingClientRect()
      const dx = x - (box.left + box.width / 2)
      const dy = y - (box.top + box.height / 2)
      const d = Math.hypot(dx, dy) || 1
      const k = Math.min(1, d / 300) * 4.5
      el.style.setProperty(
        '--look',
        `translate(${((dx / d) * k).toFixed(2)}px, ${((dy / d) * k).toFixed(2)}px)`,
      )
    }
    const move = (e: PointerEvent) => {
      x = e.clientX
      y = e.clientY
      if (!frame) frame = requestAnimationFrame(paint)
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      window.removeEventListener('pointermove', move)
      cancelAnimationFrame(frame)
    }
  }, [on, svg])
}

/** A still Brace: the wordmark, icons and anywhere she only needs to look
 * alive (she blinks and, with `follow`, watches the pointer). */
export function BraceMark({
  mood = 'happy',
  face = true,
  follow = false,
  temp = 'hot',
  className,
}: {
  temp?: Temp
  mood?: Mood
  face?: boolean
  follow?: boolean
  className?: string
}) {
  const id = React.useId().replace(/:/g, '')
  const svg = React.useRef<SVGSVGElement>(null)
  useFollow(svg, follow && face)
  return (
    <svg
      ref={svg}
      viewBox="-50 -50 100 100"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <Orb id={id} temp={temp} />
      {face && <Face mood={mood} />}
    </svg>
  )
}

export const level = (clicks: number) =>
  clicks === 0
    ? 0
    : clicks < 3
      ? 1
      : clicks < 6
        ? 2
        : clicks < 9
          ? 3
          : clicks < 12
            ? 4
            : 5

/** The wordmark: cobalt in Geist Mono 800, with Brace as the o. `disc` is
 * the one-colour version (footer, print, plain text): a flat dot instead. */
export function Wordmark({
  variant = 'brace',
  follow = false,
  className,
}: {
  variant?: 'brace' | 'disc'
  follow?: boolean
  className?: string
}) {
  return (
    <span
      role="img"
      aria-label="cobalt"
      className={cn(
        'inline-flex items-baseline font-mono font-extrabold tracking-normal',
        className,
      )}
    >
      <span aria-hidden="true">c</span>
      <span
        aria-hidden="true"
        className="relative inline-block h-[1ex] w-[max(1ch,1.3ex)]"
      >
        {variant === 'brace' ? (
          <BraceMark
            follow={follow}
            className="absolute top-1/2 left-1/2 size-[1.2ex] -translate-1/2"
          />
        ) : (
          <span className="absolute top-1/2 left-1/2 size-[1.02ex] -translate-1/2 rounded-full bg-current" />
        )}
      </span>
      <span aria-hidden="true">balt</span>
    </span>
  )
}
