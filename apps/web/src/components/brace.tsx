import * as React from 'react'
import { animate } from 'motion/react'
import { cn } from 'cn'
import { prefersLessMotion } from '~/lib/theme'
import type { BraceRenderer } from './brace-shader'

/** Brace is the mascot: a sphere of cobalt still hot from the forge. She
 * is the o of the wordmark and, alone, the app icon. She never leaves her
 * place: only her face, her heat and her shape change. */

const R = 50
const INK = '#0B1640'
const HOT = '#FF5A1F'

type Temp = 'white' | 'hot' | 'warm' | 'cold'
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

function Orb({ id, temp }: { id: string; temp: Temp }) {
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
function FaceSwap({ mood }: { mood: Mood }) {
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
function useFollow(svg: React.RefObject<SVGSVGElement | null>, on: boolean) {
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
  className,
}: {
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
      <Orb id={id} temp="hot" />
      {face && <Face mood={mood} />}
    </svg>
  )
}

const level = (clicks: number) =>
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

/** Left alone she cools from orange to blue between these two moments,
 * gets drowsy, then falls asleep. */
const COOL_FROM = 4_000
const COOL_TO = 30_000
const DROWSY_AFTER = 24_000
const SLEEP_AFTER = 33_000

/** The Brace of the landing page. Poke her and she squashes and heats up,
 * white-hot, angry and then steaming. One more poke and she melts into a
 * puddle, then pulls herself together. Left alone she cools down to blue,
 * then falls asleep; moving the pointer wakes her up.
 *
 * Her body is a WebGL2 shader (`brace-shader.ts`, loaded on its own chunk)
 * drawn under the SVG face. Until it is ready, and in browsers without
 * WebGL2, the SVG ball stands in; she does not melt then. */
export function Brace({ className }: { className?: string }) {
  const id = React.useId().replace(/:/g, '')
  const svg = React.useRef<SVGSVGElement>(null)
  const wrap = React.useRef<HTMLDivElement>(null)
  const face = React.useRef<SVGGElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [gpu, setGpu] = React.useState(false)
  const [clicks, setClicks] = React.useState(0)
  const [stage, setStage] = React.useState<'awake' | 'drowsy' | 'asleep'>(
    'awake',
  )
  const asleep = stage === 'asleep'
  const active = React.useRef(0)
  const [moment, setMoment] = React.useState<Mood | null>(null)
  const [melting, setMelting] = React.useState(false)
  const cool = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const count = React.useRef(0)
  const melted = React.useRef(false)
  const melt = React.useRef(0)
  const heat = React.useRef(1)

  const lvl = level(clicks)
  const mood: Mood =
    melting || asleep
      ? 'sleepy'
      : (moment ??
        (lvl === 1
          ? 'joy'
          : lvl === 2
            ? 'surprised'
            : lvl === 3
              ? 'annoyed'
              : lvl >= 4
                ? 'angry'
                : stage === 'drowsy'
                  ? 'drowsy'
                  : 'happy'))
  const temp: Temp =
    melting || lvl >= 3 ? 'white' : stage !== 'awake' ? 'cold' : 'hot'
  heat.current = temp === 'white' ? 2 : 1

  useFollow(svg, !asleep && !melting)

  // The shader: drawn every frame while she is on screen, with her heat
  // easing towards the one her mood asks for.
  React.useEffect(() => {
    const el = canvas.current
    if (!el) return
    let renderer: BraceRenderer | null = null
    let frame = 0
    let visible = true
    let shown = 1
    let last = performance.now()
    let gone = false
    const still = prefersLessMotion()
    const loop = (now: number) => {
      frame = 0
      if (!renderer || !visible || document.hidden) return
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      // Resting heat fades slowly with idle time; pokes heat her quickly.
      let target = heat.current
      if (target === 1) {
        const k = Math.min(
          1,
          Math.max(
            0,
            (now - active.current - COOL_FROM) / (COOL_TO - COOL_FROM),
          ),
        )
        target = 1 - k * k * (3 - 2 * k)
      }
      const rate = target > shown ? 2.5 : 1.2
      shown += (target - shown) * Math.min(1, dt * rate)
      renderer.draw({
        time: still ? 0 : now / 1000,
        temp: shown,
        melt: melt.current,
      })
      frame = requestAnimationFrame(loop)
    }
    const kick = () => {
      if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(loop)
      }
    }
    const size = new ResizeObserver(([entry]) => {
      renderer?.resize(entry.contentRect.width, entry.contentRect.height)
      kick()
    })
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      kick()
    })
    const lost = (e: Event) => {
      e.preventDefault()
      renderer = null
      setGpu(false)
    }
    void import('./brace-shader').then(({ createBraceRenderer }) => {
      if (gone) return
      renderer = createBraceRenderer(el)
      if (!renderer) return
      const box = el.getBoundingClientRect()
      renderer.resize(box.width, box.height)
      setGpu(true)
      size.observe(el)
      seen.observe(el)
      kick()
    })
    el.addEventListener('webglcontextlost', lost)
    document.addEventListener('visibilitychange', kick)
    return () => {
      gone = true
      cancelAnimationFrame(frame)
      size.disconnect()
      seen.disconnect()
      el.removeEventListener('webglcontextlost', lost)
      document.removeEventListener('visibilitychange', kick)
      renderer?.dispose()
    }
  }, [])

  // Gets drowsy, then falls asleep, when nothing moves for a while; any
  // movement wakes her (the shader cools her down meanwhile).
  React.useEffect(() => {
    let drowse: ReturnType<typeof setTimeout> | undefined
    let sleep: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      clearTimeout(drowse)
      clearTimeout(sleep)
      drowse = setTimeout(() => setStage('drowsy'), DROWSY_AFTER)
      sleep = setTimeout(() => setStage('asleep'), SLEEP_AFTER)
    }
    const wake = () => {
      active.current = performance.now()
      arm()
      setStage((was) => {
        if (was === 'asleep') {
          setMoment('surprised')
          setTimeout(() => setMoment(null), 1300)
        }
        return 'awake'
      })
    }
    active.current = performance.now()
    arm()
    window.addEventListener('pointermove', wake, { passive: true })
    window.addEventListener('keydown', wake)
    window.addEventListener('scroll', wake, { passive: true })
    return () => {
      clearTimeout(drowse)
      clearTimeout(sleep)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('keydown', wake)
      window.removeEventListener('scroll', wake)
    }
  }, [])

  // The heat goes down on its own once you stop poking.
  React.useEffect(() => {
    if (!clicks || melting) return
    cool.current = setTimeout(() => {
      count.current = Math.max(0, count.current - 3)
      setClicks(count.current)
    }, 1600)
    return () => clearTimeout(cool.current)
  }, [clicks, melting])

  const squish = (amp: number) => {
    const el = wrap.current
    if (!el || prefersLessMotion()) return
    void animate(amp, 0, {
      type: 'spring',
      stiffness: 650,
      damping: 9,
      onUpdate: (v) => {
        el.style.transform = `scale(${1 + v}, ${1 - v})`
      },
      onComplete: () => {
        el.style.transform = ''
      },
    })
  }

  // The face follows the body down into the puddle and fades out.
  const shape = (k: number) => {
    melt.current = Math.max(0, k)
    const g = face.current
    if (!g) return
    g.setAttribute(
      'transform',
      `translate(0 ${R}) scale(${1 + 0.7 * k} ${1 - 0.72 * k}) translate(0 ${-R})`,
    )
    g.setAttribute('opacity', String(Math.max(0, 1 - 1.4 * k)))
  }

  const meltDown = async () => {
    setMelting(true)
    clearTimeout(cool.current)
    await animate(0, 1, {
      duration: 1.1,
      ease: [0.5, 0, 0.75, 0.4],
      onUpdate: shape,
    })
    await new Promise((r) => setTimeout(r, 900))
    await animate(1, 0, {
      type: 'spring',
      stiffness: 140,
      damping: 9,
      onUpdate: shape,
    })
    shape(0)
    face.current?.removeAttribute('transform')
    count.current = 0
    setClicks(0)
    melted.current = false
    setMelting(false)
    setMoment('joy')
    setTimeout(() => setMoment(null), 1400)
  }

  // Counted in a ref, so pokes that land before the next render all count.
  const poke = () => {
    if (melted.current) return
    active.current = performance.now()
    setStage('awake')
    if (count.current >= 12) {
      count.current = 0
      if (!gpu || prefersLessMotion()) setClicks(0)
      else {
        melted.current = true
        void meltDown()
      }
      return
    }
    count.current += 1
    setClicks(count.current)
    squish(0.12 + level(count.current) * 0.025)
  }

  const view = '-95 -100 190 200'
  return (
    <button
      type="button"
      onClick={poke}
      aria-label="Brace, the cobalt mascot"
      className={cn(
        'cursor-pointer touch-manipulation rounded-full focus-ring select-none',
        className,
      )}
    >
      <div
        ref={wrap}
        className={cn('relative size-full', asleep && 'brace-breathe')}
      >
        <svg
          viewBox={view}
          className="absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <radialGradient id={`${id}h`}>
              <stop offset="0" stopColor={HOT} stopOpacity=".55" />
              <stop offset=".45" stopColor={HOT} stopOpacity=".18" />
              <stop offset="1" stopColor={HOT} stopOpacity="0" />
            </radialGradient>
          </defs>
          {lvl >= 4 && !melting && (
            <circle
              r={R * 1.55}
              fill={`url(#${id}h)`}
              className="brace-pulse"
            />
          )}
          {lvl >= 5 && !melting && (
            <g
              fill="none"
              stroke="#c9d2f2"
              strokeWidth="4"
              strokeLinecap="round"
            >
              <path
                d="M-24 -54q6 -10 0 -20q-6 -10 0 -20"
                className="brace-steam"
              />
              <path
                d="M24 -54q6 -10 0 -20q-6 -10 0 -20"
                className="brace-steam"
                style={{ animationDelay: '.5s' }}
              />
            </g>
          )}
          {!gpu && <Orb id={id} temp={temp} />}
        </svg>
        <canvas
          ref={canvas}
          aria-hidden="true"
          className={cn(
            'absolute inset-0 size-full transition-opacity duration-300',
            gpu ? 'opacity-100' : 'opacity-0',
          )}
        />
        <svg
          ref={svg}
          viewBox={view}
          className="absolute inset-0 size-full overflow-visible"
          aria-hidden="true"
          focusable="false"
        >
          <g ref={face}>
            <FaceSwap mood={mood} />
          </g>
          {asleep && !melting && (
            <g
              className="brace-zzz"
              fill="#c9d2f2"
              fontFamily="var(--font-mono)"
              fontWeight="800"
            >
              {[0, 1, 2].map((i) => (
                <text
                  key={i}
                  x="34"
                  y="-34"
                  fontSize={11 + i * 3}
                  style={{ animationDelay: `${i * 1.1}s` }}
                >
                  z
                </text>
              ))}
            </g>
          )}
        </svg>
      </div>
    </button>
  )
}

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
