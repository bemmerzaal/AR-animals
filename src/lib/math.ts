import { CatmullRomCurve3, Vector3 } from 'three'

/** Vaste toevalsreeks, zodat een wereld er elke keer hetzelfde uitziet. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const TAU = Math.PI * 2
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const mod = (x: number, n: number) => ((x % n) + n) % n
export const wrapAngle = (a: number) => mod(a + Math.PI, TAU) - Math.PI

function hash2(x: number, y: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function noise2(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const u = x - xi, v = y - yi
  const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v)
  return lerp(
    lerp(hash2(xi, yi), hash2(xi + 1, yi), su),
    lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), su),
    sv,
  )
}

export function fbm2(x: number, y: number, oct = 4) {
  let s = 0, a = 0.5
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y)
    x = x * 2.03 + 17.1
    y = y * 2.03 + 9.2
    a *= 0.5
  }
  return s
}

export type Key = { t: number; p: [number, number] | [number, number, number] } & Record<string, unknown>

export interface Sample {
  pos: Vector3
  yaw: number
  pitch: number
  speed: number
  turn: number
  /** Afgelegde weg, voor een loopcyclus zonder glijdende poten. */
  dist: number
}

/**
 * Een gesloten route in de tijd. Sleutels geven waar een dier op welk moment is;
 * snelheid en kijkrichting volgen daaruit. Twee sleutels op dezelfde plek is stilstaan; met
 * `pivot` (graden per seconde) draait het dier daar aan het eind in de nieuwe looprichting. Na `period` seconden sluit alles naadloos aan.
 */
export class Track {
  private n: number
  private data: Float32Array
  readonly length: number

  constructor(keys: Key[], readonly period: number, opts: { hz?: number; turnSmooth?: number; pivot?: number } = {}) {
    const hz = opts.hz ?? 30
    const n = (this.n = Math.round(period * hz))
    const P = keys.map((k) => new Vector3(k.p[0], k.p.length === 3 ? k.p[1] : 0, k.p.length === 3 ? k.p[2] : k.p[1]))
    const pos: Vector3[] = []
    for (let i = 0; i < n; i++) {
      const t = (i / n) * period
      let k = keys.length - 1
      for (let j = 0; j < keys.length; j++) if (keys[j].t <= t) k = j
      if (t < keys[0].t) k = keys.length - 1
      const at = (j: number) => keys[mod(j, keys.length)].t + Math.floor(j / keys.length) * period
      const pt = (j: number) => P[mod(j, keys.length)]
      const tt = t < keys[0].t ? t + period : t
      const t0 = at(k), t1 = at(k + 1), h = t1 - t0
      const u = (tt - t0) / h
      const slope = (j: number) => {
        // Monotone helling per as: staan is dan echt stilstaan
        const a = pt(j).clone().sub(pt(j - 1)).divideScalar(at(j) - at(j - 1))
        const b = pt(j + 1).clone().sub(pt(j)).divideScalar(at(j + 1) - at(j))
        const la = a.length(), lb = b.length()
        if (la < 1e-4 || lb < 1e-4) return new Vector3()
        const m = a.add(b).multiplyScalar(0.5)
        return m.clampLength(0, Math.min(la, lb) * 2)
      }
      const m0 = slope(k).multiplyScalar(h), m1 = slope(k + 1).multiplyScalar(h)
      const u2 = u * u, u3 = u2 * u
      pos.push(
        pt(k).clone().multiplyScalar(2 * u3 - 3 * u2 + 1)
          .addScaledVector(m0, u3 - 2 * u2 + u)
          .addScaledVector(pt(k + 1), -2 * u3 + 3 * u2)
          .addScaledVector(m1, u3 - u2),
      )
    }
    const d = (this.data = new Float32Array(n * 8))
    let yaw = 0
    const yaws: number[] = []
    const dir = (i: number) => pos[mod(i + 1, n)].clone().sub(pos[mod(i - 1, n)])
    // Twee rondes, zodat de richting ook bij het begin klopt
    for (let r = 0; r < 2; r++)
      for (let i = 0; i < n; i++) {
        const v = dir(i)
        const sp = (Math.hypot(v.x, v.z) * hz) / 2
        if (sp > 0.03) {
          const target = Math.atan2(v.x, v.z)
          yaw += wrapAngle(target - yaw) * clamp((sp * 8) / hz)
        }
        yaws[i] = yaw
      }
    if (opts.pivot) {
      const still = pos.map((_, i) => dir(i).length() * hz < 0.06)
      for (let i = 0; i < n; i++) {
        if (!still[i] || still[mod(i - 1, n)]) continue
        let len = 0
        while (len < n && still[(i + len) % n]) len++
        if (len < hz / 2 || len === n) continue
        const a = yaws[mod(i - 1, n)], v = dir(i + len)
        const by = wrapAngle(Math.atan2(v.x, v.z) - a)
        const span = Math.min(len, Math.ceil((Math.abs(by) / TAU) * (360 / opts.pivot) * 1.5 * hz) + 1)
        for (let j = 0; j < len; j++) yaws[(i + j) % n] = a + by * smooth(len - span, len, j + 1)
        // Na het draaien loopt het dier meteen recht de goede kant op
        let y = a + by
        for (let j = len; j < len + hz && !still[(i + j) % n]; j++) {
          const d = dir(i + j)
          y += wrapAngle(Math.atan2(d.x, d.z) - y)
          yaws[(i + j) % n] = y
        }
      }
    }
    const w = Math.max(1, Math.round((opts.turnSmooth ?? 0.25) * hz))
    let dist = 0
    for (let i = 0; i < n; i++) {
      let s = 0, c = 0
      for (let j = -w; j <= w; j++) {
        s += Math.sin(yaws[mod(i + j, n)])
        c += Math.cos(yaws[mod(i + j, n)])
      }
      const v = dir(i).multiplyScalar(hz / 2)
      const sp = v.length()
      const flat = Math.hypot(v.x, v.z)
      d.set([pos[i].x, pos[i].y, pos[i].z, Math.atan2(s, c), Math.atan2(v.y, Math.max(flat, 0.2)), sp, 0, dist], i * 8)
      dist += sp / hz
    }
    this.length = dist
    for (let i = 0; i < n; i++) {
      const a = d[mod(i - w, n) * 8 + 3], b = d[mod(i + w, n) * 8 + 3]
      d[i * 8 + 6] = (wrapAngle(b - a) * hz) / (2 * w)
    }
  }

  at(time: number, out?: Sample): Sample {
    out ??= { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }
    const d = this.data
    const cycles = Math.floor(time / this.period)
    const f = (mod(time, this.period) / this.period) * this.n
    const i = Math.floor(f) % this.n, u = f - Math.floor(f)
    const a = i * 8, b = ((i + 1) % this.n) * 8
    out.pos.set(lerp(d[a], d[b], u), lerp(d[a + 1], d[b + 1], u), lerp(d[a + 2], d[b + 2], u))
    out.yaw = d[a + 3] + wrapAngle(d[b + 3] - d[a + 3]) * u
    out.pitch = lerp(d[a + 4], d[b + 4], u)
    out.speed = lerp(d[a + 5], d[b + 5], u)
    out.turn = lerp(d[a + 6], d[b + 6], u)
    const next = b === 0 ? this.length : d[b + 7]
    out.dist = lerp(d[a + 7], next, u) + cycles * this.length
    return out
  }
}

/** Waarde die in de tijd verloopt tussen sleutels en rondloopt. */
export function curve(keys: [number, number][], period: number) {
  return (time: number) => {
    const t = mod(time, period)
    for (let i = 0; i < keys.length; i++) {
      const [t0, v0] = keys[i]
      const last = i === keys.length - 1
      const [t1, v1] = last ? [keys[0][0] + period, keys[0][1]] : keys[i + 1]
      if (t >= t0 && t < t1) return lerp(v0, v1, smooth(t0, t1, t))
    }
    const [t0, v0] = keys[keys.length - 1]
    return lerp(v0, keys[0][1], smooth(t0, keys[0][0] + period, t + period))
  }
}

/** Gelijkmatig rondje door een lijst punten. */
export function loop(points: [number, number, number][], period: number, offset = 0) {
  const c = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), true, 'centripetal')
  const n = Math.max(24, points.length * 6)
  const keys: Key[] = []
  for (let i = 0; i < n; i++) {
    const p = c.getPointAt(i / n)
    keys.push({ t: (i / n) * period, p: [p.x, p.y, p.z] })
  }
  const track = new Track(keys, period)
  return { at: (t: number, o?: Sample) => track.at(t + offset * period, o), period }
}
