import * as React from 'react'
import { animate } from 'motion/react'
import {
  CheckCircleIcon,
  GitMergeIcon,
  GitPullRequestIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import type { BrandIcon } from '~/components/brand-icons'
import type { BraceRenderer } from '~/components/brace-shader'
import type { Mood, Temp } from '~/components/brace'
import type { Landings, createLandings } from './landing-physics'
import { siClaude, siCursor } from '~/components/brand-icons'
import { siCodex, siGooglegemini, siOpencode } from '~/components/agent-icons'
import { BraceMark, FaceSwap, Orb, level, useFollow } from '~/components/brace'
import { Badge } from '~/components/ui/badge'
import { prefersLessMotion } from '~/lib/theme'

const falling: Array<{
  title: string
  icon: BrandIcon
  size: 'lg' | 'md'
  tint?: string
}> = [
  {
    title: 'Retry failed webhooks',
    icon: siClaude,
    size: 'lg',
    tint: '#D97757',
  },
  { title: 'Dark mode for invoices', icon: siCodex, size: 'md' },
  { title: 'Fix the flaky login test', icon: siCursor, size: 'lg' },
  {
    title: 'Cache the build',
    icon: siGooglegemini,
    size: 'md',
    tint: '#2E5BFF',
  },
  { title: 'Drop the old API', icon: siOpencode, size: 'lg' },
  { title: 'Faster search', icon: siClaude, size: 'md', tint: '#D97757' },
  { title: 'Export to CSV', icon: siCodex, size: 'lg' },
  { title: 'Rate limit sign-ups', icon: siCursor, size: 'md' },
  {
    title: 'Translate the emails',
    icon: siClaude,
    size: 'lg',
    tint: '#D97757',
  },
]

function Mark({ icon, className }: { icon: BrandIcon; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cn('shrink-0 fill-current', className)}
    >
      <path d={icon.path} />
    </svg>
  )
}

function ChangeHead({ patch, landed }: { patch: number; landed?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <Badge tone={landed ? 'merged' : 'success'}>
        {landed ? <GitMergeIcon /> : <GitPullRequestIcon />}
        {landed ? 'Landed' : 'Open'}
      </Badge>
      <span className="tabular-nums">#216</span>
      <span className="ml-auto">Patch set {patch}</span>
    </div>
  )
}

const changeTitle = (
  <p className="mt-3 text-xl leading-snug font-bold tracking-[-0.015em] sm:text-[36px]">
    Retry failed webhooks
  </p>
)

type Step = {
  says: string
  text: string
  mood: Mood
  temp: Temp
  heat: number
  tilt: string
  card: React.ReactNode
}

const steps: Array<Step> = [
  {
    says: 'Fresh off your agent.',
    text: 'Every change says which machine, tool and model wrote it.',
    mood: 'happy',
    temp: 'hot',
    heat: 1.2,
    tilt: '-rotate-3',
    card: (
      <>
        <ChangeHead patch={1} />
        {changeTitle}
        <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px] text-muted-foreground sm:text-base">
          <span className="flex items-center gap-2 text-foreground">
            <Mark icon={siClaude} className="size-5 text-[#D97757]" />
            Claude Code
          </span>
          <span>Claude Opus 5.6</span>
          <span>dana’s MacBook</span>
        </p>
      </>
    ),
  },
  {
    says: 'Not landing that.',
    text: 'An open high finding holds the change back, whoever raised it.',
    mood: 'annoyed',
    temp: 'white',
    heat: 2,
    tilt: 'rotate-2',
    card: (
      <>
        <p className="flex items-center gap-2 font-semibold text-danger">
          <WarningIcon weight="fill" className="size-6" />
          High
          <code className="ml-auto truncate font-mono text-[13px] font-normal text-muted-foreground">
            src/webhooks/retry.ts:41
          </code>
        </p>
        <p className="mt-3 text-xl leading-snug font-bold tracking-[-0.015em] sm:text-[36px]">
          Nothing stops the retries. A dead endpoint is called forever.
        </p>
      </>
    ),
  },
  {
    says: 'Much better.',
    text: 'Same change, new patch set. You read only what moved.',
    mood: 'joy',
    temp: 'hot',
    heat: 1.1,
    tilt: '-rotate-2',
    card: (
      <>
        <ChangeHead patch={2} />
        <pre className="mt-4 overflow-hidden rounded-xl font-mono text-[13px] leading-9 sm:text-[21px] sm:leading-14">
          <div className="bg-danger/15 px-4">- while (!sent) {'{'}</div>
          <div className="bg-success/15 px-4">
            + while (!sent && tries {'<'} 8) {'{'}
          </div>
        </pre>
      </>
    ),
  },
  {
    says: 'Landed.',
    text: 'Checks passed on the exact code that landed. You pressed the button.',
    mood: 'happy',
    temp: 'cold',
    heat: 0,
    tilt: 'rotate-0',
    card: (
      <>
        <ChangeHead patch={2} landed />
        {changeTitle}
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-[15px] sm:text-base">
          {['build', 'test', 'AI review', 'policy'].map((c) => (
            <li key={c} className="flex items-center gap-1.5">
              <CheckCircleIcon weight="fill" className="size-5 text-success" />
              {c}
            </li>
          ))}
        </ul>
      </>
    ),
  },
]

function Card({
  children,
  tilt,
}: {
  children: React.ReactNode
  tilt?: string
}) {
  return (
    <div
      className={cn(
        'w-full max-w-[740px] rounded-[28px] bg-card p-5 text-left text-card-foreground shadow-2xl shadow-black/30 sm:p-9',
        tilt,
      )}
    >
      {children}
    </div>
  )
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a))
  return k * k * (3 - 2 * k)
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k

const FIRST = 0.8
const EACH = 0.95

type Shape = { x: number; y: number; r: number }

const resting = (w: number, h: number): Shape => {
  if (w < 900) {
    const r = Math.min(w * 0.54, h * 0.3)
    return { x: w * 0.6, y: h - r * 0.42, r }
  }
  const r = Math.min(w * 0.285, h * 0.46)
  return { x: w * 0.735, y: h - r * 0.3, r }
}

const cover = (w: number, h: number, r: number, x: number, y: number) => {
  let size = r
  const reach = () => {
    const cx = x + size * 0.2
    const cy = y + size * 0.28
    return Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy))
  }
  for (let i = 0; i < 60 && reach() > size * 0.98; i++) size *= 1.04
  return { x: x + size * 0.2, y: y + size * 0.28, r: size }
}

const inside = (w: number, h: number): Shape =>
  cover(w, h, Math.hypot(w, h) * 0.64, w / 2, h * 0.16)

const landed = (w: number, h: number): Shape =>
  cover(w, h, Math.hypot(w, h) * 0.98, -w * 0.28, -h * 0.3)

const between = (a: Shape, b: Shape, k: number): Shape => ({
  x: mix(a.x, b.x, k),
  y: mix(a.y, b.y, k),
  r: a.r * Math.pow(b.r / a.r, k),
})

const heatAt = (at: number) => {
  const i = clamp(Math.floor(at), 0, steps.length - 1)
  const next = steps[Math.min(i + 1, steps.length - 1)]
  return mix(steps[i].heat, next.heat, smooth(0.72, 1.1, at - i + 0.1))
}

const set = (el: HTMLElement | SVGElement, x: number, y: number, r: number) => {
  el.style.setProperty('--x', `${x.toFixed(2)}px`)
  el.style.setProperty('--y', `${y.toFixed(2)}px`)
  el.style.setProperty('--r', `${r.toFixed(2)}px`)
}

const DROWSY_AFTER = 24_000
const SLEEP_AFTER = 33_000

export function LandingStage({ children }: { children: React.ReactNode }) {
  const id = React.useId().replace(/:/g, '')
  const section = React.useRef<HTMLElement>(null)
  const stage = React.useRef<HTMLDivElement>(null)
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const ball = React.useRef<SVGSVGElement>(null)
  const face = React.useRef<SVGSVGElement>(null)
  const head = React.useRef<HTMLDivElement>(null)
  const copy = React.useRef<HTMLDivElement>(null)
  const pills = React.useRef<HTMLUListElement>(null)
  const button = React.useRef<HTMLButtonElement>(null)
  const landings = React.useRef<Landings | null>(null)
  const melt = React.useRef(0)
  const squish = React.useRef(0)
  const poked = React.useRef(0)
  const count = React.useRef(0)
  const busy = React.useRef(false)

  const [gpu, setGpu] = React.useState(false)
  const [step, setStep] = React.useState(-1)
  const [clicks, setClicks] = React.useState(0)
  const [melting, setMelting] = React.useState(false)
  const [moment, setMoment] = React.useState<Mood | null>(null)
  const [rest, setRest] = React.useState<'awake' | 'drowsy' | 'asleep'>('awake')

  const lvl = level(clicks)
  const told = step < 0 ? null : steps[step]
  const pokedMood: Mood | null =
    lvl === 0
      ? null
      : (['joy', 'surprised', 'annoyed', 'angry', 'angry'] as const)[lvl - 1]
  const mood: Mood =
    told?.mood ??
    (melting
      ? 'sleepy'
      : (moment ??
        pokedMood ??
        (rest === 'asleep'
          ? 'sleepy'
          : rest === 'drowsy'
            ? 'drowsy'
            : 'happy')))
  const temp: Temp =
    told?.temp ??
    (lvl >= 3 || melting ? 'white' : rest === 'awake' ? 'hot' : 'cold')
  poked.current = lvl >= 3 || melting ? 1 : rest === 'awake' ? 0 : -1

  useFollow(face, step < 0 && rest !== 'asleep' && !melting)
  React.useEffect(() => {
    if (step >= 0)
      face.current?.style.setProperty('--look', 'translate(0px, 0.5px)')
  }, [step])

  React.useEffect(() => {
    const root = section.current
    const box = stage.current
    const surface = canvas.current
    if (!root || !box || !surface) return
    const still = prefersLessMotion()
    let renderer: BraceRenderer | null = null
    let gone = false
    let frame = 0
    let visible = true
    let last = performance.now()
    let w = box.clientWidth
    let h = box.clientHeight
    let at = -1
    let shown = 1
    let molten: string | null = null
    let create: typeof createLandings | null = null
    let built = { w, h }
    const build = () => {
      const list = pills.current
      if (!create || !list) return
      built = { w, h }
      landings.current?.dispose()
      landings.current = create(list, w, h, resting(w, h), still)
    }

    const paint = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const bounds = root.getBoundingClientRect()
      const goal = bounds.height > h * 1.5 ? clamp(-bounds.top / h, 0, 9) : 0
      at = at < 0 ? goal : at + (goal - at) * Math.min(1, dt * 12)
      if (Math.abs(goal - at) < 0.0005) at = goal

      const zoom = smooth(0.02, 0.85, at)
      const story = (at - FIRST) / EACH
      const cold = smooth(2.75, 3.25, story)
      const start = resting(w, h)
      const orb = between(
        between(start, inside(w, h), zoom),
        landed(w, h),
        cold,
      )
      const u = orb.r / 50

      const want = mix(1 + poked.current, heatAt(story), smooth(0.4, 0.8, at))
      shown += (want - shown) * Math.min(1, dt * (want > shown ? 5 : 3))
      renderer?.draw({
        time: still ? 0 : now / 1000,
        temp: shown,
        melt: melt.current * (1 - zoom),
        view: { x: -orb.x / u, y: -orb.y / u, w: w / u, h: h / u },
      })
      if (ball.current) {
        set(ball.current, orb.x, orb.y, orb.r)
      }

      const small = Math.min(h * 0.0078, w * 0.0135)
      const fu = mix(start.r / 50, small, zoom)
      const fx = mix(start.x, w / 2, zoom)
      const fy = mix(
        start.y - start.r * 0.3,
        (w < 768 ? 108 : 64) + h * 0.125,
        zoom,
      )
      const m = melt.current * (1 - zoom)
      const s = squish.current
      if (head.current) {
        set(head.current, fx, fy + m * start.r * 1.5, fu * 50)
        head.current.style.scale = `${1 + s} ${(1 - s) * (1 - 0.6 * m)}`
      }
      if (face.current) {
        face.current.style.clipPath = `inset(-40% -40% ${36.5 * smooth(0.45, 0.75, at)}% -40%)`
      }
      if (copy.current) {
        const k = 1 - smooth(0.05, 0.4, at)
        copy.current.style.opacity = String(k)
        copy.current.style.visibility = k < 0.01 ? 'hidden' : 'visible'
      }
      if (pills.current) {
        const k = 1 - smooth(0.4, 0.65, at)
        pills.current.style.opacity = String(k)
        pills.current.style.visibility = k < 0.01 ? 'hidden' : 'visible'
      }
      if (button.current) {
        button.current.style.transform = `translate(${start.x - start.r}px, ${start.y - start.r}px)`
        button.current.style.width =
          button.current.style.height = `${start.r * 2}px`
        button.current.style.visibility = at > 0.1 ? 'hidden' : 'visible'
      }
      landings.current?.tick(dt, orb, at, melt.current > 0.3)
      const tone =
        bounds.bottom < 32 || at < 0.02
          ? null
          : zoom < 0.7
            ? 'clear'
            : cold > 0.5
              ? 'cold'
              : 'hot'
      if (tone !== molten) {
        molten = tone
        if (tone) document.documentElement.dataset.molten = tone
        else delete document.documentElement.dataset.molten
      }
      setStep(at < FIRST ? -1 : clamp(Math.floor(story), 0, steps.length - 1))
    }

    const loop = (now: number) => {
      frame = 0
      if (!visible || document.hidden || gone) return
      paint(now)
      frame = requestAnimationFrame(loop)
    }
    const kick = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(loop)
    }
    const size = new ResizeObserver(() => {
      w = box.clientWidth
      h = box.clientHeight
      renderer?.resize(w, h)
      if (w !== built.w || Math.abs(h - built.h) > 120) build()
      kick()
    })
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (!visible) {
        molten = null
        delete document.documentElement.dataset.molten
      }
      kick()
    })
    const lost = (e: Event) => {
      e.preventDefault()
      renderer = null
      setGpu(false)
    }
    size.observe(box)
    seen.observe(root)
    surface.addEventListener('webglcontextlost', lost)
    document.addEventListener('visibilitychange', kick)
    void import('~/components/brace-shader').then((shader) => {
      if (gone) return
      renderer = shader.createBraceRenderer(surface)
      if (!renderer) return
      renderer.resize(w, h)
      setGpu(true)
    })
    void import('./landing-physics').then((physics) => {
      if (gone) return
      create = physics.createLandings
      build()
    })
    return () => {
      gone = true
      delete document.documentElement.dataset.molten
      cancelAnimationFrame(frame)
      size.disconnect()
      seen.disconnect()
      surface.removeEventListener('webglcontextlost', lost)
      document.removeEventListener('visibilitychange', kick)
      renderer?.dispose()
      landings.current?.dispose()
      landings.current = null
    }
  }, [])

  React.useEffect(() => {
    let drowse: ReturnType<typeof setTimeout> | undefined
    let sleep: ReturnType<typeof setTimeout> | undefined
    const wake = () => {
      clearTimeout(drowse)
      clearTimeout(sleep)
      drowse = setTimeout(() => setRest('drowsy'), DROWSY_AFTER)
      sleep = setTimeout(() => setRest('asleep'), SLEEP_AFTER)
      setRest('awake')
    }
    wake()
    const events = ['pointermove', 'keydown', 'scroll'] as const
    events.forEach((e) => window.addEventListener(e, wake, { passive: true }))
    return () => {
      clearTimeout(drowse)
      clearTimeout(sleep)
      events.forEach((e) => window.removeEventListener(e, wake))
    }
  }, [])

  React.useEffect(() => {
    if (!clicks || melting) return
    const t = setTimeout(() => {
      count.current = Math.max(0, count.current - 3)
      setClicks(count.current)
    }, 1600)
    return () => clearTimeout(t)
  }, [clicks, melting])

  const meltDown = async () => {
    busy.current = true
    setMelting(true)
    const shape = (k: number) => {
      melt.current = Math.max(0, k)
    }
    await animate(0, 1, {
      duration: 1,
      ease: [0.5, 0, 0.75, 0.4],
      onUpdate: shape,
    })
    await new Promise((r) => setTimeout(r, 900))
    landings.current?.bounce(1.6)
    await animate(1, 0, {
      type: 'spring',
      stiffness: 140,
      damping: 11,
      onUpdate: shape,
    })
    melt.current = 0
    count.current = 0
    busy.current = false
    setClicks(0)
    setMelting(false)
    setMoment('joy')
    setTimeout(() => setMoment(null), 1400)
  }

  const poke = () => {
    if (busy.current) return
    const calm = prefersLessMotion()
    if (count.current >= 12) {
      count.current = 0
      if (!gpu || calm) setClicks(0)
      else void meltDown()
      return
    }
    count.current += 1
    setClicks(count.current)
    if (calm) return
    landings.current?.bounce(0.55 + 0.1 * level(count.current))
    void animate(0.09, 0, {
      type: 'spring',
      stiffness: 650,
      damping: 9,
      onUpdate: (v) => {
        squish.current = v
      },
    })
  }

  return (
    <>
      <section ref={section} className="stage relative -mt-29 md:-mt-16">
        <div id="agents" className="absolute top-[100svh]" />
        <div
          ref={stage}
          className="sticky top-0 h-svh min-h-[560px] overflow-hidden"
        >
          {!gpu && (
            <svg
              ref={ball}
              viewBox="-50 -50 100 100"
              className="stage-orb"
              aria-hidden="true"
            >
              <Orb id={id} temp={temp} />
            </svg>
          )}
          <canvas
            ref={canvas}
            aria-hidden="true"
            className={cn('absolute inset-0 size-full', !gpu && 'opacity-0')}
          />
          <div ref={head} aria-hidden="true" className="stage-orb stage-face">
            <svg
              ref={face}
              viewBox="-50 -50 100 100"
              className="size-full overflow-visible"
            >
              <FaceSwap mood={mood} />
            </svg>
          </div>
          <button
            ref={button}
            type="button"
            onClick={poke}
            aria-label="Brace, the cobalt mascot"
            className="absolute top-0 left-0 cursor-pointer touch-manipulation rounded-full focus-ring select-none"
          />
          <ul
            ref={pills}
            aria-label="Changes opened by agents"
            className="pointer-events-none absolute inset-0"
          >
            {falling.map((f, i) => (
              <li
                key={f.title}
                className={cn(
                  'pointer-events-auto absolute top-0 left-0 flex cursor-grab touch-pan-y items-center rounded-[20px] bg-[#f4f5fa] font-semibold text-[#0B1640] tracking-[-0.01em] whitespace-nowrap opacity-0 shadow-xl shadow-black/25 select-none dark:shadow-black/50 active:cursor-grabbing',
                  f.size === 'lg'
                    ? 'h-12 gap-2.5 px-4 text-[15px] md:h-17 md:gap-3.5 md:px-5.5 md:text-[21px]'
                    : 'h-10 gap-2 px-3.5 text-[13px] md:h-14 md:gap-3 md:px-4.5 md:text-[17px]',
                  i > 5 && 'max-md:hidden',
                )}
              >
                <span style={{ color: f.tint }}>
                  <Mark
                    icon={f.icon}
                    className={
                      f.size === 'lg'
                        ? 'size-5 md:size-8'
                        : 'size-4.5 md:size-6'
                    }
                  />
                </span>
                {f.title}
              </li>
            ))}
          </ul>
          <div
            ref={copy}
            className="pointer-events-none absolute inset-x-0 top-0 mx-auto max-w-6xl px-6 pt-34 md:pt-[max(6.5rem,13svh)] [&_a]:pointer-events-auto [&_button]:pointer-events-auto"
          >
            {children}
          </div>
          <ol className="stage-steps">
            {steps.map((s, i) => (
              <li
                key={s.says}
                aria-hidden={i !== step || undefined}
                className={cn(
                  'pointer-events-none absolute inset-x-0 top-[39svh] md:top-[34svh] flex flex-col items-center px-6 text-center transition-opacity duration-200',
                  i === step ? 'opacity-100' : 'opacity-0',
                  i === steps.length - 1 ? 'text-white' : 'text-[#0B1640]',
                )}
              >
                <h2
                  className={cn(
                    'text-[clamp(46px,8vw,128px)] leading-[0.95] font-extrabold tracking-[-0.035em] text-balance transition-[scale] duration-500 ease-[cubic-bezier(.2,1.6,.4,1)]',
                    i === step ? 'scale-100' : 'scale-75',
                  )}
                >
                  {s.says}
                </h2>
                <p className="mt-4 max-w-[46ch] text-lg leading-snug font-medium text-balance sm:text-[22px]">
                  {s.text}
                </p>
                <div
                  className={cn(
                    'mt-[5svh] flex w-full justify-center transition-[translate,rotate] duration-600 ease-[cubic-bezier(.2,1.2,.4,1)]',
                    i === step
                      ? 'translate-y-0'
                      : i < step
                        ? '-translate-y-10 -rotate-6'
                        : 'translate-y-[30svh] rotate-12',
                  )}
                >
                  <Card tilt={s.tilt}>{s.card}</Card>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <ol className="stage-list mx-auto max-w-2xl space-y-20 px-6 py-24">
        {steps.map((s) => (
          <li key={s.says}>
            <BraceMark mood={s.mood} temp={s.temp} className="size-20" />
            <h2 className="mt-5 text-[clamp(40px,9vw,72px)] leading-none font-extrabold tracking-[-0.03em]">
              {s.says}
            </h2>
            <p className="mt-4 mb-6 text-lg text-muted-foreground">{s.text}</p>
            <Card>{s.card}</Card>
          </li>
        ))}
      </ol>
    </>
  )
}
