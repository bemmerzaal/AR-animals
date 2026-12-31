import {
  Color, DoubleSide, Group, InstancedMesh, Mesh, MeshStandardMaterial, Vector3, CircleGeometry, BufferAttribute,
  BufferGeometry, Points, PointsMaterial,
} from 'three'
import { tex } from '../lib/assets'
import { clamp, curve, fbm2, noise2, rng, smooth, Track, type Key } from '../lib/math'
import { acacia, clock, evenLight, grassTuft, ground, mound, patch, rock, scatter, sway, vec2 } from '../lib/nature'
import { walker } from '../lib/species'
import type { Pose, Walker } from '../lib/walker'
import type { World } from './world'

const R = 15.5
/** De hele jacht past in deze lus. */
const T = 48
const HOLE = { x: -1.6, z: -0.6, r: 3.1 }

const holeDist = (x: number, z: number) => {
  const dx = x - HOLE.x, dz = z - HOLE.z
  return Math.hypot(dx, dz) + (noise2(x * 0.7 + 5, z * 0.7) - 0.5) * 1.5
}
const height = (x: number, z: number) => {
  const d = Math.hypot(x, z)
  const hills = (fbm2(x * 0.13 + 3, z * 0.13 + 8, 3) - 0.44) * 1.5 * smooth(5, 14, d)
  const edge = smooth(11.5, 15.5, d) * 0.55 * fbm2(x * 0.3, z * 0.3 + 20, 2)
  return hills + edge + (fbm2(x * 0.9, z * 0.9, 3) - 0.45) * 0.12 - (1 - smooth(HOLE.r - 1.7, HOLE.r + 0.5, holeDist(x, z))) * 0.65
}

const rad = Math.PI / 180
const polar = (deg: number, r: number): [number, number] => [Math.cos(deg * rad) * r, Math.sin(deg * rad) * r]

/** Maakt van hoek/afstand-sleutels een route met genoeg tussenpunten voor ronde bochten. */
function ring(keys: { t: number; a: number; r: number }[]) {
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
  return new Track(out, T, { pivot: 60 })
}

interface Actor {
  w: Walker
  track: Track
  pose: (t: number) => Partial<Pose>
}

export async function savanna(): Promise<World> {
  const group = new Group()
  const r = rng(11)

  // --- Landschap ---
  const soil = new MeshStandardMaterial({
    map: tex('soil'), normalMap: tex('soil_n', 1, false), normalScale: vec2(1.3), roughness: 0.97, vertexColors: true,
  })
  const strata = new MeshStandardMaterial({ map: tex('soil'), normalMap: tex('soil_n', 1, false), roughness: 1, color: 0x9a7350, side: DoubleSide })
  const dryBand = new Color(1.12, 1.02, 0.82), mud = new Color(0.42, 0.36, 0.3), green = new Color(0.86, 0.92, 0.62)
  const g = ground({
    radius: R, height, material: soil, rimMaterial: strata, bottom: -1.7, tile: 4.5, segments: 130,
    tint: (x, z, _y, c) => {
      c.lerp(dryBand, fbm2(x * 0.35, z * 0.35, 3))
      const h = holeDist(x, z)
      c.lerp(green, (1 - smooth(HOLE.r, HOLE.r + 2.2, h)) * 0.7)
      c.lerp(mud, 1 - smooth(HOLE.r - 0.6, HOLE.r + 0.35, h))
      const track = 1 - smooth(0.3, 1.6, Math.abs(Math.hypot(x, z) - 9.4))
      c.multiplyScalar(1 - 0.1 * track)
    },
  })
  group.add(g.group)

  const pond = new Mesh(
    new CircleGeometry(HOLE.r + 0.75, 64).rotateX(-Math.PI / 2),
    new MeshStandardMaterial({ color: 0x3b4a3c, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.86, normalMap: tex('water_n', 2, false), normalScale: vec2(0.12) }),
  )
  pond.position.set(HOLE.x, -0.33, HOLE.z)
  pond.receiveShadow = true
  patch(pond.material as MeshStandardMaterial, 'pond', (s) => {
    s.uniforms.uTime = clock
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_NORMALMAP\nvNormalMapUv += vec2(uTime * 0.012, uTime * 0.007);\n#endif')
  })
  group.add(pond)

  const trees: [number, number, number, number][] = [[2.9, 3.4, 5.2, 3], [-12.2, 5.6, 5.8, 8], [10.4, -10.2, 6.3, 21], [-7.6, -12.2, 4.6, 34]]
  for (const [x, z, h, seed] of trees) {
    const t = acacia(seed, h)
    t.position.set(x, height(x, z), z)
    t.rotation.y = seed
    group.add(t)
  }

  const stone = new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), roughness: 0.92, color: 0xd9b48c })
  const kopje: [number, number, number, number, number][] = [
    [12.4, 0.4, 5.2, 1.55, 1], [11.2, 0.1, 6.6, 1.05, 2], [13.3, 0.2, 3.4, 0.9, 5], [11.0, 0.05, 4.2, 0.55, 7], [-13.4, 0.2, -2.6, 0.95, 4], [-12.6, 0, -3.7, 0.55, 9],
  ]
  for (const [x, y, z, s, seed] of kopje) {
    const m = new Mesh(rock(seed), stone)
    m.position.set(x, height(x, z) + y, z)
    m.scale.set(s * 1.2, s, s)
    m.rotation.y = seed * 2
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }
  const pebble = scatter(rock(12, 1), stone, 130, R - 0.4, 5, height, (x, z, q) =>
    holeDist(x, z) < HOLE.r - 0.3 ? 0 : 0.04 + q() ** 4 * 0.24, { tilt: 1, sink: 0.25 })
  pebble.castShadow = pebble.receiveShadow = true
  group.add(pebble)

  const hill = new Mesh(mound(3), new MeshStandardMaterial({ map: tex('soil', 2), normalMap: tex('soil_n', 2, false), roughness: 1, color: 0xc98a5e }))
  hill.position.set(-4.6, height(-4.6, 12.6) - 0.05, 12.6)
  hill.castShadow = hill.receiveShadow = true
  group.add(hill)

  // --- Gras: laag en open op de renbaan, hoog waar de leeuwin sluipt ---
  const grassMat = sway(evenLight(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.85 })), 0.07, 1.6, 0.8)
  const onTrack = (x: number, z: number) => 1 - smooth(1.1, 2.4, Math.abs(Math.hypot(x, z) - 9.3))
  const stalk = (x: number, z: number) => {
    const a = Math.atan2(z, x) / rad
    return Math.hypot(x, z) > 7 && a > -80 && a < -2 ? 1 : 0
  }
  const shade = (c: Color, q: () => number) => c.setRGB(0.85 + q() * 0.3, 0.85 + q() * 0.25, 0.8 + q() * 0.25)
  const free = (x: number, z: number) => holeDist(x, z) > HOLE.r + 0.35 && !trees.some(([a, b]) => Math.hypot(x - a, z - b) < 0.35)
  const straw = new Color(0x8f7440), strawTip = new Color(0xd8bd7c), low = new Color(0x776c36), lowTip = new Color(0xc2ac62)
  const tufts: InstancedMesh[] = [
    scatter(grassTuft(1, 15, 0.34, 0.24, low, lowTip), grassMat, 2600, R - 0.15, 21, height, (x, z, q) =>
      free(x, z) && q() > onTrack(x, z) * 0.72 && fbm2(x * 0.5, z * 0.5, 2) > 0.27 ? 0.6 + q() * 0.7 : 0, { color: shade }),
    scatter(grassTuft(2, 20, 0.85, 0.24, straw, strawTip), grassMat, 950, R - 0.2, 22, height, (x, z, q) => {
      if (!free(x, z)) return 0
      const s = stalk(x, z)
      const clump = fbm2(x * 0.42 + 9, z * 0.42, 2)
      if (s ? q() < 0.55 : onTrack(x, z) > 0.1 || clump < 0.42) return 0
      return 0.7 + q() * 0.55
    }, { color: shade }),
    scatter(grassTuft(4, 24, 0.7, 0.16, new Color(0x4c5a2a), new Color(0x93a052)), grassMat, 150, 6, 23, height, (x, z, q) => {
      const d = holeDist(x, z)
      return d > HOLE.r + 0.1 && d < HOLE.r + 0.7 && x < -1 ? 0.7 + q() * 0.7 : 0
    }),
  ]
  tufts.forEach((t) => (t.receiveShadow = true))
  group.add(...tufts)

  // --- Dieren ---
  const actors: Actor[] = []
  const add = async (name: Parameters<typeof walker>[0], track: Track, pose: Actor['pose'], scale = 1) => {
    const w = await walker(name)
    w.scale.multiplyScalar(scale)
    actors.push({ w, track, pose })
    group.add(w)
  }

  // De jacht: sluipen (0-13), sprint (13-25), uithijgen (25-31), teruglopen (31-48)
  const crouch = curve([[0, 1], [12.6, 1], [13.6, 0], [44, 0], [47, 1]], T)
  const pant = curve([[0, 0], [25, 0], [27, 0.45], [32, 0.35], [36, 0]], T)
  const hunter = (da: number, dr: number, lag: number) => ring([
    { t: 0, a: -66 + da, r: 9.4 + dr }, { t: 6, a: -38 + da, r: 9.8 + dr }, { t: 7.6, a: -38 + da, r: 9.8 + dr },
    { t: 12.8, a: -14 + da * 0.7, r: 9.2 + dr }, { t: 14.6, a: 12 - lag, r: 9 + dr * 0.8 }, { t: 18, a: 122 - lag, r: 9.4 + dr * 0.6 },
    { t: 21.5, a: 240 - lag, r: 9 + dr * 0.6 }, { t: 23.4, a: 298 - lag, r: 8.8 + dr * 0.6 }, { t: 25.4, a: 330 - lag, r: 8.2 + dr },
    { t: 27, a: 338 - lag, r: 7.9 + dr }, { t: 31, a: 338 - lag, r: 7.9 + dr },
    // Terug met een echte bocht aan beide kanten
    { t: 32.8, a: 345 - lag, r: 8.3 + dr }, { t: 34.2, a: 347 - lag, r: 9.3 + dr }, { t: 35.4, a: 341 - lag, r: 10.2 + dr },
    { t: 44.6, a: 294.5 + da, r: 10.5 + dr }, { t: 46.2, a: 288.5 + da, r: 10 + dr },
  ])
  const hunterPose = (t: number) => ({ crouch: crouch(t), graze: pant(t), tail: 0.7, look: crouch(t) > 0.5 ? 0 : undefined })
  await Promise.all([
    add('lioness', hunter(0, 0, 0), hunterPose),
    add('lioness', hunter(-9, 1.7, 13), hunterPose, 0.95),
    // Zebra's: de eerste is het doelwit en ontsnapt met een haakse bocht
    ...[
      { a: 20, r: 8.6, gap: 0, dr: 0 }, { a: 31, r: 9.9, gap: 17, dr: 1.1 }, { a: 35, r: 8.0, gap: 24, dr: -0.8 }, { a: 44, r: 9.3, gap: 37, dr: 0.4 }, { a: 52, r: 10.6, gap: 46, dr: 1.4 },
    ].map((z, i) => {
      const e = i * 0.12
      // Grazen: stilstaan en af en toe een paar passen vooruit
      const nip = 3.6
      const track = ring([
        { t: 0, a: z.a - nip, r: z.r }, { t: 4 + i, a: z.a - nip, r: z.r }, { t: 5.6 + i, a: z.a, r: z.r }, { t: 12.6, a: z.a, r: z.r },
        { t: 14 + e, a: 33 + z.gap * 0.8, r: 9.2 + z.dr }, { t: 18, a: 142 + z.gap, r: 9.4 + z.dr }, { t: 21.5, a: 253 + z.gap, r: 9 + z.dr },
        { t: 23.4, a: 309 + z.gap, r: (i ? 9 : 9.9) + z.dr }, { t: 25.5, a: 352 + z.gap * 0.8, r: (i ? 9.4 : 10.9) + z.dr * 0.8 },
        // Uitlopen in dezelfde richting: ze komen precies uit waar de lus begint
        { t: 30.4 + i * 0.3, a: 360 + z.a - 2 * nip, r: z.r }, { t: 37 + i * 1.3, a: 360 + z.a - 2 * nip, r: z.r }, { t: 38.6 + i * 1.3, a: 360 + z.a - nip, r: z.r },
      ])
      const eat = curve([[0, 1], [5 + i * 1.3, 1], [6.2 + i * 1.3, 0], [8 + i, 0], [9 + i * 0.3, i === 2 ? 0 : 1], [12.2, i === 2 ? 0 : 1], [12.9, 0], [38 + i, 0], [40.5 + i, 1]], T)
      const alert = curve([[0, 0], [12.4, 0], [13, 1], [16, 0], [27, 0], [29, 1], [36, 1], [38, 0]], T)
      return add('zebra', track, (t) => ({ graze: eat(t), headUp: alert(t) }), 0.93 + r() * 0.12)
    }),
    // Olifanten drinken aan de poel
    add('elephant', new Track([
      { t: 0, p: [6.2, -4.3] }, { t: 2, p: [6.2, -4.3] }, { t: 4.7, p: [4.5, -2.5] }, { t: 7.4, p: [2.55, -1.9] },
      { t: 28, p: [2.55, -1.9] }, { t: 30.7, p: [4.2, -3.6] }, { t: 33.2, p: [6.2, -4.3] },
    ], T, { turnSmooth: 0.4, pivot: 32 }), (t) => ({ graze: curve([[8, 0], [11, 1], [20, 1], [22.5, 0]], T)(t) })),
    add('elephant', new Track([
      { t: 0, p: [5.6, 1.3] }, { t: 5, p: [5.6, 1.3] }, { t: 9.4, p: [2.3, 1.7] },
      { t: 31, p: [2.3, 1.7] }, { t: 35.4, p: [5.6, 1.3] },
    ], T, { turnSmooth: 0.4, pivot: 40 }), (t) => ({ graze: curve([[10, 0], [13, 1], [23, 1], [25.5, 0]], T)(t) }), 0.52),
    add('giraffe', new Track([
      { t: 0, p: [-11, 3.2] }, { t: 18, p: [-11, 3.2] }, { t: 23.4, p: [-11.5, -1.7] }, { t: 40, p: [-11.5, -1.7] }, { t: 45.4, p: [-11, 3.2] },
    ], T, { turnSmooth: 0.4, pivot: 35 }), (t) => ({ headUp: 0.4, look: Math.sin(t * 0.4) * 0.25 })),
    add('lion', new Track([
      { t: 0, p: [9.7, 11.0] }, { t: 9, p: [9.7, 11.0] }, { t: 14.4, p: [5.6, 12.9] }, { t: 33, p: [5.6, 12.9] }, { t: 38.4, p: [9.7, 11.0] },
    ], T, { turnSmooth: 0.4, pivot: 55 }), (t) => ({ look: Math.sin(t * 0.5) * 0.35 })),
    ...[[-3, -12.6], [-1.4, -13.6], [0.8, -12.8], [-4.6, -14]].map(([x, z], i) =>
      add('gazelle', new Track([
        { t: 0, p: [x, z] }, { t: 5 + i, p: [x, z] }, { t: 6.1 + i, p: [x + 0.5, z + 0.15] }, { t: 18.6 + i * 0.1, p: [x + 0.5, z + 0.15] }, { t: 20.6, p: [x + 7.2, z + 1.9 - i * 0.35] },
        { t: 22, p: [x + 8.6, z + 2.5 - i * 0.3] }, { t: 29.5 + i * 0.6, p: [x + 8.6, z + 2.5 - i * 0.3] }, { t: 39 + i * 0.6, p: [x, z] },
      ], T, { pivot: 100 }), (t) => ({ graze: curve([[0, 1], [4 + i, 1], [4.8 + i, 0], [6.2 + i, 0], [7.5 + i, 1], [17.6, 1], [18.2, 0], [43, 0], [45, 1]], T)(t), headUp: curve([[17.5, 0], [18.3, 1], [28, 1], [30, 0]], T)(t), tail: 2.5 }), 0.95 + r() * 0.1)),
  ])

  // --- Stof achter de galop ---
  const N = 260
  const dustG = new BufferGeometry()
  const dp = new Float32Array(N * 3).fill(-50), da = new Float32Array(N)
  dustG.setAttribute('position', new BufferAttribute(dp, 3))
  dustG.setAttribute('aAge', new BufferAttribute(da, 1))
  const dustM = new PointsMaterial({ color: 0xcfa877, size: 1, transparent: true, depthWrite: false })
  const dustScale = { value: 1 }
  patch(dustM, 'dust', (s) => {
    s.uniforms.uK = dustScale
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAge; varying float vAge; uniform float uK;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
        vAge = aAge;
        gl_PointSize = uK * (0.35 + aAge * 1.5) * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / gl_Position.w;`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAge;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor.a = 0.24 * (1.0 - smoothstep(0.0, 1.0, d)) * smoothstep(0.0, 0.12, vAge) * (1.0 - vAge); }`)
  })
  const dust = new Points(dustG, dustM)
  dust.frustumCulled = false
  group.add(dust)
  const vel = Array.from({ length: N }, () => new Vector3())
  da.fill(2)
  let next = 0, owed = 0

  const mark = new Vector3()
  const sample = { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }
  return {
    group, radius: R, bottom: -1.7,
    sun: { dir: new Vector3(-0.72, 0.62, 0.42), color: 0xffd9a0, intensity: 3.6 },
    env: { name: 'sunset', intensity: 0.75 },
    sky: { top: new Color(0x8fb4cc), horizon: new Color(0xf2d9ae), ground: new Color(0xb89466) },
    camera: { from: [15, 8.5, 17], to: [0.5, 0.6, 0] },
    sound: {
      bed: 'savanna', volume: 0.8,
      cues: [
        { name: 'lioness', at: 8, every: T, volume: 0.5 }, { name: 'zebra', at: 12.5, every: T, volume: 0.8 },
        { name: 'gallop', at: 13, every: T, volume: 1 }, { name: 'elephant', at: 14.4, every: T, volume: 0.7 },
        { name: 'gazelle', at: 18, every: T, volume: 0.35 }, { name: 'rumble', at: 28, every: T, volume: 0.6 },
        { name: 'drink', at: 9.5, every: T, volume: 0.6 }, { name: 'lion', at: 40, every: T, volume: 0.8 },
      ],
    },
    update(time, dt) {
      for (const { w, track, pose } of actors) {
        const s = track.at(time, sample)
        w.position.set(s.pos.x, height(s.pos.x, s.pos.z), s.pos.z)
        w.rotation.y = s.yaw
        // Lijf volgt de helling
        const f = 0.6 * w.gait.height
        const sx = Math.sin(s.yaw) * f, sz = Math.cos(s.yaw) * f
        w.rotation.x = -Math.atan2(height(s.pos.x + sx, s.pos.z + sz) - height(s.pos.x - sx, s.pos.z - sz), 2 * f) * 0.8
        w.rotation.z = clamp(-s.turn * s.speed * 0.012, -0.22, 0.22)
        const p = pose(time)
        w.pose({ speed: s.speed, dist: s.dist, turn: s.turn, ...p }, time)
        if (s.speed > 3.2 && dt > 0) {
          owed += dt * s.speed * 1.6
          while (owed > 1) {
            owed--
            next = (next + 1) % N
            mark.set(w.position.x - sx + (Math.random() - 0.5) * 0.3, w.position.y + 0.1, w.position.z - sz + (Math.random() - 0.5) * 0.3)
            mark.toArray(dp, next * 3)
            da[next] = 0
            vel[next].set((Math.random() - 0.5) * 0.7 + sx * 0.5, 0.35 + Math.random() * 0.5, (Math.random() - 0.5) * 0.7 + sz * 0.5)
          }
        }
      }
      for (let i = 0; i < N; i++) {
        if (da[i] >= 1) {
          dp[i * 3 + 1] = -50
          continue
        }
        da[i] += dt * 0.6
        dp[i * 3] += vel[i].x * dt
        dp[i * 3 + 1] += vel[i].y * dt
        dp[i * 3 + 2] += vel[i].z * dt
        vel[i].multiplyScalar(1 - dt * 1.4)
      }
      const h = dust.parent?.userData.viewHeight as number | undefined
      dustScale.value = (h ?? 1000) / 2
      dustG.attributes.position.needsUpdate = true
      dustG.attributes.aAge.needsUpdate = true
    },
  }
}
