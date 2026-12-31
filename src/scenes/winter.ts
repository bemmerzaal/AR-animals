import {
  Color, CircleGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Vector3,
} from 'three'
import { moveActor, ring, type Actor } from '../lib/actors'
import { tex } from '../lib/assets'
import { birch, cards, shaded, snowCap, spruceParts } from '../lib/flora'
import { curve, fbm2, noise2, rng, smooth, Track } from '../lib/math'
import { grassTuft, ground, rock, scatter, sway, tube, vec2 } from '../lib/nature'
import { walker } from '../lib/species'
import { Weather } from '../lib/weather'
import type { World } from './world'

const R = 14
/** De jacht begint als de storm gaat liggen, dus beide delen één lus. */
const T = 75
/** Sneeuwbui: elke 75 seconden, de eerste begint na 18 seconden. */
const STORM = { at: 18, every: T, lasts: 28 }
const LAKE = { x: -2.6, z: -1.2, r: 3.3 }
const ICE = -0.2

const lake = (x: number, z: number) => Math.hypot((x - LAKE.x) * 0.85, z - LAKE.z) - LAKE.r + (noise2(x * 0.6 + 9, z * 0.6) - 0.5) * 1.5
const height = (x: number, z: number) => {
  const d = Math.hypot(x, z)
  const hills = (fbm2(x * 0.14 + 11, z * 0.14 + 4, 3) - 0.38) * 2.0 * smooth(5, 13, d)
  const drift = (fbm2(x * 0.5 + 2, z * 0.28, 3) - 0.45) * 0.3
  return hills + drift + 0.1 - (1 - smooth(-0.7, 0.5, lake(x, z))) * 0.75
}

export async function winter(): Promise<World> {
  const group = new Group()
  const r = rng(53)
  const tmp = new Object3D()

  const snow = new MeshStandardMaterial({ map: tex('snow'), normalMap: tex('snow_n', 1, false), normalScale: vec2(0.9), roughness: 0.82, vertexColors: true, color: 0xdfe6ee })
  const shade = new Color(0.8, 0.87, 0.97)
  const g = ground({
    radius: R, height, material: snow, bottom: -1.7, tile: 4.5, segments: 130,
    rimMaterial: new MeshStandardMaterial({ map: tex('soil'), normalMap: tex('soil_n', 1, false), roughness: 1, color: 0x8a8480, side: DoubleSide }),
    tint: (_x, _z, y, c) => c.lerp(shade, smooth(0.3, -0.3, y) * 0.7),
  })
  group.add(g.group)

  // --- Bevroren meertje ---
  const ice = new Mesh(new CircleGeometry(LAKE.r + 2.2, 64).rotateX(-Math.PI / 2), new MeshPhysicalMaterial({
    color: 0x6f9fb5, roughness: 0.16, clearcoat: 0.6, map: tex('snow'), normalMap: tex('rock_n', 1, false), normalScale: vec2(0.12), transparent: true, opacity: 0.93,
  }))
  ice.position.set(LAKE.x, ICE, LAKE.z)
  ice.receiveShadow = true
  group.add(ice)

  // --- Sparren: dicht achterin, de voorkant en het pad van de dieren blijven open ---
  const lane = (x: number, z: number) => Math.abs(Math.hypot(x, z) - 8.6)
  const spots: [number, number, number][] = []
  const wood = (x: number, z: number) => {
    const d = Math.hypot(x, z), front = x + z > 6
    if (lake(x, z) < 1 || lane(x, z) < 2.5) return false
    if (front && d > 6) return false
    return d > 9 || (d < 6.8 && lake(x, z) > 1.4 && x + z < -5 && noise2(x, z) > 0.5)
  }
  for (let i = 0; i < 900 && spots.length < 44; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * (R - 0.7), x = Math.cos(a) * d, z = Math.sin(a) * d
    if (wood(x, z) && spots.every(([p, q]) => Math.hypot(x - p, z - q) > 1.55)) spots.push([x, z, 0.62 + r() * 0.5])
  }
  const bark = new MeshStandardMaterial({ map: tex('bark'), normalMap: tex('bark_n', 1, false), roughness: 0.95, color: 0x9a8a7c })
  const needle = cards('spruce', 0xe8eef4, 0.05, 6)
  for (let k = 0; k < 3; k++) {
    const { trunk, arms } = spruceParts(k + 1, 6.4)
    const mine = spots.filter((_, i) => i % 3 === k)
    for (const [geo, mat, depth] of [[trunk, bark, undefined], [arms, needle.mat, needle.depth]] as const) {
      const m = shaded(new InstancedMesh(geo, mat, mine.length), depth)
      mine.forEach(([x, z, s], i) => {
        tmp.position.set(x, height(x, z), z)
        tmp.rotation.y = i * 2.4 + k
        tmp.scale.setScalar(s)
        tmp.updateMatrix()
        m.setMatrixAt(i, tmp.matrix)
      })
      m.computeBoundingSphere()
      group.add(m)
    }
  }
  for (const [x, z, h, seed] of [[4.4, -4.2, 6.2, 1], [5.4, -3.0, 5.2, 2], [-5.2, 3.9, 5.8, 3], [-4.0, 4.7, 4.8, 4], [1.6, 5.2, 5.0, 5], [11.6, 4.6, 5.4, 6]] as const) {
    const b = birch(seed, h)
    b.position.set(x, height(x, z), z)
    group.add(b)
  }

  // --- Keien, omgevallen stam en dor gras onder de sneeuw ---
  const stone = snowCap(new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), roughness: 0.9, color: 0x7e8488 }))
  for (const [x, z, s, seed] of [[2.6, 1.6, 0.8, 1], [3.5, 2.2, 0.45, 2], [-7.0, -0.6, 0.7, 3], [0.6, -5.8, 0.75, 4], [11.4, 1.0, 1.1, 5], [12.0, 2.6, 0.6, 6], [2.2, 12.2, 0.8, 7], [-11.6, 5.4, 1.0, 8]] as const) {
    const m = shaded(new Mesh(rock(seed + 60, 3), stone))
    m.position.set(x, height(x, z) + s * 0.25, z)
    m.scale.set(s * 1.25, s, s)
    m.rotation.y = seed
    group.add(m)
  }
  const log = shaded(new Mesh(tube([0, 1, 2, 3, 4, 5].map((i) => new Vector3(i * 0.72, 0.03 * Math.sin(i * 2), 0.06 * i)), [0.3, 0.27, 0.25, 0.23, 0.2, 0.14], 12, 0.8), snowCap(bark.clone(), 0.35, 0.65)))
  log.position.set(1.2, height(2.8, 3.8) + 0.2, 3.7)
  log.rotation.y = 0.35
  group.add(log)
  const straw = sway(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.9 }), 0.09, 1.7, 0.6)
  const tufts = scatter(grassTuft(9, 9, 0.5, 0.12, new Color(0x6b5a3a), new Color(0xc7b48a)), straw, 260, R - 0.4, 95, height, (x, z, q) =>
    lake(x, z) > 0.4 && fbm2(x * 0.5 + 6, z * 0.5, 2) > 0.52 ? 0.6 + q() * 0.8 : 0)
  tufts.castShadow = true
  group.add(tufts)

  // --- Dieren ---
  const actors: Actor[] = []
  const add = async (name: Parameters<typeof walker>[0], track: Track, pose: Actor['pose'], scale = 1) => {
    const w = await walker(name)
    w.scale.multiplyScalar(scale)
    actors.push({ w, track, pose })
    group.add(w)
  }
  // Huilen (7-14), door de storm naderen (22-35), jagen (45-57), opgeven en terug (63-71)
  const howl = curve([[0, 0], [6.6, 0], [8, 1], [13.5, 1], [15, 0]], T)
  const stalk = curve([[0, 0], [22, 0], [25, 0.8], [44, 1], [45.6, 0]], T)
  const tired = curve([[0, 0], [58, 0], [59.5, 0.5], [62.5, 0.4], [63.5, 0]], T)
  await Promise.all([
    ...[{ a: 0, r: 9.2, lag: 0, s: 1 }, { a: -13, r: 8, lag: 14, s: 0.94 }, { a: -17, r: 10, lag: 26, s: 0.9 }].map((q, i) => add('wolf', ring([
      { t: 0, a: -96 + q.a, r: q.r }, { t: 22 + i * 0.7, a: -96 + q.a, r: q.r }, { t: 34.5 + i * 0.5, a: -40 + q.a, r: q.r }, { t: 45.2 + i * 0.15, a: -40 + q.a, r: q.r },
      { t: 47.2 + i * 0.1, a: -6 - q.lag, r: 9 + (q.r - 9) * 0.7 }, { t: 51, a: 108 - q.lag, r: 8.9 + (q.r - 9) * 0.5 }, { t: 54.6, a: 220 - q.lag, r: 8.7 + (q.r - 9) * 0.6 },
      { t: 57, a: 278 - q.lag, r: q.r }, { t: 58.8, a: 296 - q.lag, r: q.r }, { t: 63, a: 296 - q.lag, r: q.r },
      { t: 63 + (32 - q.lag - q.a) * 0.19, a: 264 + q.a, r: q.r },
    ], T, 75), (t) => ({ crouch: stalk(t), graze: tired(t), headUp: i < 2 ? howl(t - i * 0.8) * 3 : 0, tail: 0.6 }), q.s)),
    ...[{ a: 18, r: 8.3, gap: 0, dr: -0.3 }, { a: 32, r: 9.7, gap: 15, dr: 0.8 }, { a: 38, r: 7.5, gap: 25, dr: -0.9 }, { a: 52, r: 8.9, gap: 39, dr: 0.3 }].map((q, i) => {
      const nip = 4.5, e = i * 0.12
      const track = ring([
        { t: 0, a: q.a - nip, r: q.r }, { t: 7 + i * 2, a: q.a - nip, r: q.r }, { t: 8.4 + i * 2, a: q.a, r: q.r }, { t: 45.2, a: q.a, r: q.r },
        { t: 47 + e, a: 36 + q.gap * 0.8, r: 9 + q.dr }, { t: 51, a: 150 + q.gap, r: 9 + q.dr }, { t: 54.6, a: 262 + q.gap, r: 8.8 + q.dr }, { t: 57, a: 316 + q.gap, r: 8.9 + q.dr },
        { t: 62.6 + i * 0.4, a: 360 + q.a - nip, r: q.r },
      ], T)
      const eat = curve([[0, 1], [6 + i * 2, 1], [7.2 + i * 2, 0], [9 + i * 2, 0], [10.5 + i * 2, 1], [19 + i, 1], [21 + i, 0], [48, 0], [67 + i, 0], [70 + i, 1]], T)
      const alert = curve([[0, 0], [42, 0], [43, 1], [46, 0], [62, 0], [64, 1], [67, 0]], T)
      return add('reindeer', track, (t) => ({ graze: eat(t), headUp: alert(t) }), [1, 0.94, 0.9, 1.02][i])
    }),
    // De vos steekt het ijs over en kruipt bij de kei weg voor de storm
    add('fox', new Track([
      { t: 0, p: [-0.2, 3.7] }, { t: 5, p: [-0.2, 3.7] }, { t: 9.4, p: [-2.2, 0.5] }, { t: 14, p: [-2.2, 0.5] }, { t: 17, p: [-0.6, -1.7] }, { t: 20.4, p: [1.8, -4.1] },
      { t: 50, p: [1.8, -4.1] }, { t: 53, p: [2.4, -1.6] }, { t: 56.4, p: [1.0, 1.3] }, { t: 59.4, p: [-0.2, 3.7] },
    ], T, { turnSmooth: 0.35, pivot: 80 }), (t) => ({
      graze: curve([[0, 0], [1, 0.9], [3.5, 0.9], [4.6, 0], [10, 0], [11, 1], [13, 1], [13.8, 0], [61, 0], [64, 0.9], [69, 0.9], [71, 0]], T)(t),
      crouch: curve([[0, 0], [22, 0], [24, 1], [47, 1], [49.4, 0]], T)(t),
    })),
  ])
  const floor = (x: number, z: number) => (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2 ? Math.max(height(x, z), ICE) : height(x, z))

  const weather = new Weather({ kind: 'snow', radius: R - 0.1, top: 9, height, base: 0.03, ...STORM })
  group.add(weather)

  return {
    group, radius: R, bottom: -1.7,
    sun: { dir: new Vector3(-0.7, 0.5, 0.45), color: 0xffd9a8, intensity: 3.1 },
    env: { name: 'studio', intensity: 0.46 },
    sky: { top: new Color(0x9db7cf), horizon: new Color(0xe8e4e2), ground: new Color(0xb4bfca) },
    camera: { from: [14, 9, 17.5], to: [0, 1.2, 0] },
    sound: { bed: 'winter', volume: 0.8, cues: [
      { name: 'reindeer', at: 3, every: T, volume: 0.6 }, { name: 'wolf', at: 7.6, every: T, volume: 0.8 }, { name: 'fox', at: 14.2, every: T, volume: 0.5 },
      { name: 'trot', at: 45.4, every: T, volume: 0.9 }, { name: 'reindeer', at: 65, every: T, volume: 0.6 },
      { name: 'blizzard', at: STORM.at, every: STORM.every, volume: 0.8 },
    ] },
    mood: weather.mood,
    update(t) {
      for (const a of actors) moveActor(a, t, floor)
      weather.update(t, group.userData.viewHeight as number | undefined)
    },
  }
}
