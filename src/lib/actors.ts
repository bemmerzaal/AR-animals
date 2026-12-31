import type { Object3D, Vector3 } from 'three'
import { Vector3 as V3 } from 'three'
import { clamp, Track, type Key, type Sample } from './math'
import type { HeightFn } from './nature'
import type { Pose, Walker } from './walker'

const rad = Math.PI / 180
export const polar = (deg: number, r: number): [number, number] => [Math.cos(deg * rad) * r, Math.sin(deg * rad) * r]

/** Maakt van hoek/afstand-sleutels een route met genoeg tussenpunten voor ronde bochten. */
export function ring(keys: { t: number; a: number; r: number }[], period: number, pivot = 60) {
  const out: Key[] = []
  keys.forEach((k, i) => {
    out.push({ t: k.t, p: polar(k.a, k.r) })
    const n = keys[i + 1]
    if (!n) return
    const steps = Math.floor(Math.abs(n.a - k.a) / 22)
    for (let j = 1; j <= steps; j++) {
      const u = j / (steps + 1)
      out.push({ t: k.t + (n.t - k.t) * u, p: polar(k.a + (n.a - k.a) * u, k.r + (n.r - k.r) * u) })
    }
  })
  return new Track(out, period, { pivot })
}

export interface Actor {
  w: Walker
  track: Track
  pose: (t: number) => Partial<Pose>
}

const s: Sample = { pos: new V3() as Vector3, yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }

/** Zet een landdier op zijn route: op de grond, met het lijf langs de helling. */
export function moveActor({ w, track, pose }: Actor, time: number, height: HeightFn): Sample {
  track.at(time, s)
  const o = w as Object3D
  o.position.set(s.pos.x, height(s.pos.x, s.pos.z), s.pos.z)
  o.rotation.y = s.yaw
  const f = 0.6 * w.gait.height, sx = Math.sin(s.yaw) * f, sz = Math.cos(s.yaw) * f
  o.rotation.x = -Math.atan2(height(s.pos.x + sx, s.pos.z + sz) - height(s.pos.x - sx, s.pos.z - sz), 2 * f) * 0.8
  o.rotation.z = clamp(-s.turn * s.speed * 0.012, -0.22, 0.22)
  w.pose({ speed: s.speed, dist: s.dist, turn: s.turn, ...pose(time) }, time)
  return s
}
