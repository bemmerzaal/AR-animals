import {
  Color, CircleGeometry, DoubleSide, Group, InstancedMesh, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Vector3,
} from 'three'
import { moveActor, type Actor } from '../lib/actors'
import { tex } from '../lib/assets'
import { birch, cards, shaded, snowCap, spruceParts } from '../lib/flora'
import { fbm2, noise2, rng, smooth } from '../lib/math'
import { grassTuft, ground, rock, scatter, sway, tube, vec2 } from '../lib/nature'
import { Weather } from '../lib/weather'
import type { World } from './world'

const R = 14
/** Sneeuwbui: elke 75 seconden, de eerste begint na 18 seconden. */
const STORM = { at: 18, every: 75, lasts: 28 }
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
    if (lake(x, z) < 1 || lane(x, z) < 1.7) return false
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
  for (const [x, z, h, seed] of [[4.4, -4.2, 6.2, 1], [5.4, -3.0, 5.2, 2], [-6.2, 4.6, 5.8, 3], [-5.0, 5.4, 4.8, 4], [1.6, 5.2, 5.0, 5], [11.6, 4.6, 5.4, 6]] as const) {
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

  const actors: Actor[] = []

  const weather = new Weather({ kind: 'snow', radius: R - 0.1, top: 9, height, base: 0.03, ...STORM })
  group.add(weather)

  return {
    group, radius: R, bottom: -1.7,
    sun: { dir: new Vector3(-0.7, 0.5, 0.45), color: 0xffd9a8, intensity: 3.1 },
    env: { name: 'studio', intensity: 0.46 },
    sky: { top: new Color(0x9db7cf), horizon: new Color(0xe8e4e2), ground: new Color(0xb4bfca) },
    camera: { from: [14, 9, 17.5], to: [0, 1.2, 0] },
    sound: { bed: 'winter', volume: 0.8, cues: [{ name: 'blizzard', at: STORM.at, every: STORM.every, volume: 0.8 }] },
    mood: weather.mood,
    update(t) {
      for (const a of actors) moveActor(a, t, height)
      weather.update(t, group.userData.viewHeight as number | undefined)
    },
  }
}
