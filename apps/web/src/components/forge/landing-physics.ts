import Matter from 'matter-js'

const { Bodies, Body, Composite, Constraint, Engine } = Matter

type Shape = { x: number; y: number; r: number }

export type Landings = {
  tick: (dt: number, orb: Shape, at: number, melted: boolean) => void
  bounce: (power: number) => void
  dispose: () => void
}

const STEP = 1000 / 60
const WALL = 400

export function createLandings(
  list: HTMLElement,
  w: number,
  h: number,
  orb: Shape,
  still: boolean,
): Landings {
  const engine = Engine.create({ gravity: { x: 0, y: 1.25 } })
  const abort = new AbortController()
  let size = orb.r
  const ball = Bodies.circle(orb.x, orb.y, orb.r, { isStatic: true })
  let edges: Array<Matter.Body> = []
  let open = false
  let hole = false
  let spare = 0
  let grip: Matter.Constraint | null = null

  const items = [...list.children]
    .filter((el): el is HTMLElement => el instanceof HTMLElement)
    .filter((el) => el.offsetWidth > 0)
    .map((el) => ({
      el,
      w: el.offsetWidth,
      h: el.offsetHeight,
      body: Bodies.rectangle(0, 0, el.offsetWidth, el.offsetHeight, {
        chamfer: { radius: Math.min(20, el.offsetHeight / 2 - 1) },
        restitution: 0.35,
        friction: 0.3,
        frictionAir: 0.012,
        density: 0.001,
      }),
    }))

  const drop = () => {
    items.forEach(({ body }, i) => {
      const lane = [0.8, 0.62, 0.7, 0.3, 0.88, 0.55, 0.16, 0.76, 0.42][i % 9]
      Body.setPosition(body, { x: w * lane, y: -120 - i * h * 0.22 })
      Body.setVelocity(body, { x: 0, y: 4 })
      Body.setAngle(body, ((i * 37) % 50) / 100 - 0.25)
      Body.setAngularVelocity(body, 0)
    })
  }

  const wall = () => {
    Composite.remove(engine.world, edges)
    const tall = h * 8
    edges = [
      Bodies.rectangle(w / 2, h + WALL / 2, w * 4, WALL, { isStatic: true }),
      Bodies.rectangle(-WALL / 2, 0, WALL, tall, { isStatic: true }),
      Bodies.rectangle(w + WALL / 2, 0, WALL, tall, { isStatic: true }),
    ]
    if (!open) Composite.add(engine.world, edges)
  }

  const step = () => {
    for (const { body } of items) {
      const tilt = Math.atan2(Math.sin(body.angle), Math.cos(body.angle))
      Body.setAngularVelocity(body, body.angularVelocity - tilt * 0.004)
    }
    Engine.update(engine, STEP)
  }

  const paint = () => {
    for (const { el, body, w: bw, h: bh } of items) {
      el.style.opacity = '1'
      el.style.transform = `translate(${body.position.x - bw / 2}px, ${body.position.y - bh / 2}px) rotate(${body.angle}rad)`
    }
  }

  Composite.add(engine.world, [ball, ...items.map((i) => i.body)])
  wall()
  drop()
  if (still) {
    for (let i = 0; i < 600; i++) step()
    paint()
  }

  const point = (e: PointerEvent) => {
    const box = list.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const release = () => {
    if (grip) Composite.remove(engine.world, grip)
    grip = null
  }
  if (!still) {
    for (const { el, body } of items) {
      el.addEventListener(
        'pointerdown',
        (e) => {
          release()
          const p = point(e)
          grip = Constraint.create({
            pointA: p,
            bodyB: body,
            pointB: { x: p.x - body.position.x, y: p.y - body.position.y },
            length: 0,
            stiffness: 0.12,
            damping: 0.08,
          })
          Composite.add(engine.world, grip)
        },
        { signal: abort.signal },
      )
    }
    window.addEventListener(
      'pointermove',
      (e) => {
        if (grip) grip.pointA = point(e)
      },
      { signal: abort.signal, passive: true },
    )
    for (const end of ['pointerup', 'pointercancel', 'blur'] as const) {
      window.addEventListener(end, release, { signal: abort.signal })
    }
  }

  const place = (next: Shape) => {
    if (Math.abs(next.r - size) > 0.5) {
      Body.scale(ball, next.r / size, next.r / size)
      size = next.r
    }
    Body.setPosition(ball, next)
  }

  return {
    tick(dt, next, at, melted) {
      if (still) return
      if (!open && at > 0.06) {
        open = true
        release()
        Composite.remove(engine.world, edges)
      } else if (open && at < 0.02) {
        open = false
        place(next)
        wall()
        drop()
      }
      if (at > 0.7) return
      if (melted !== hole) {
        hole = melted
        if (melted) Composite.remove(engine.world, ball)
        else Composite.add(engine.world, ball)
      }
      place(next)
      spare = Math.min(spare + dt * 1000, STEP * 3)
      while (spare >= STEP) {
        step()
        spare -= STEP
      }
      paint()
    },
    bounce(power) {
      for (const { body } of items) {
        const away = (body.position.x - ball.position.x) / size
        const near = Math.max(0.35, 1.3 - Math.abs(away) * 0.6)
        Body.setVelocity(body, {
          x: body.velocity.x + away * 4 * power,
          y: -24 * power * near,
        })
        Body.setAngularVelocity(body, away * 0.03 * power)
      }
    },
    dispose() {
      abort.abort()
      Engine.clear(engine)
      Composite.clear(engine.world, false)
    },
  }
}
