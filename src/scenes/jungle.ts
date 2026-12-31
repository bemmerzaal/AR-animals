import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, DoubleSide, Group, InstancedMesh, Mesh, MeshStandardMaterial, Object3D, ShaderMaterial, Vector3,
} from 'three'
import { moveActor, type Actor } from '../lib/actors'
import { tex } from '../lib/assets'
import { bigLeaf, cards, fern, jungleTree, palm, shaded } from '../lib/flora'
import { clamp, curve, fbm2, lerp, noise2, rng, smooth, TAU, Track, loop, type Sample } from '../lib/math'
import { clock, evenLight, grassTuft, ground, patch, rock, scatter, sway, vec2 } from '../lib/nature'
import { swimmer, walker } from '../lib/species'
import { Weather } from '../lib/weather'
import type { World } from './world'

const R = 13
const WATER = -0.16
const uLight = { value: 1 }
/** Alles in deze wereld herhaalt zich samen met de bui. */
const T = 80
/** Bui: elke 80 seconden, de eerste begint na 16 seconden. */
const STORM = { at: 16, every: T, lasts: 30, flashes: [7, 13.5, 20] }

const POOL = { x: -3.7, z: -4.3, r: 2.5 }
const STREAM: [number, number][] = [[-3.7, -4.3], [-3.0, -1.4], [-4.4, 1.6], [-3.4, 4.6], [-4.6, 7.4], [-5.4, 9.2]]

const streamDist = (x: number, z: number) => {
  let m = 99
  for (let i = 1; i < STREAM.length; i++) {
    const [ax, az] = STREAM[i - 1], [bx, bz] = STREAM[i]
    const u = clamp(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2))
    m = Math.min(m, Math.hypot(x - ax - (bx - ax) * u, z - az - (bz - az) * u))
  }
  return m
}
/** Afstand tot de waterkant; onder nul is water. */
const shore = (x: number, z: number) => {
  const wob = (noise2(x * 0.9 + 4, z * 0.9) - 0.5) * 0.7
  return Math.min(Math.hypot(x - POOL.x, z - POOL.z) - POOL.r, streamDist(x, z) - 0.75, Math.hypot(x + 5.4, z - 9.2) - 1.3) + wob
}
const height = (x: number, z: number) => {
  const d = Math.hypot(x, z)
  const cliff = 2.9 * (1 - smooth(1.6, 4.4, Math.hypot(x + 8.2, z + 8.6)))
  const land = 0.12 + (fbm2(x * 0.22 + 7, z * 0.22 + 2, 3) - 0.42) * 1.2 * smooth(4, 12, d) + (fbm2(x * 0.8, z * 0.8, 3) - 0.45) * 0.16
  const s = shore(x, z)
  return lerp(-0.62, Math.max(land, 0.02) + cliff, smooth(-0.8, 0.75, s))
}

export async function jungle(): Promise<World> {
  const group = new Group()
  const r = rng(31)

  // --- Bodem ---
  const soil = new MeshStandardMaterial({ map: tex('moss'), normalMap: tex('moss_n', 1, false), normalScale: vec2(1.1), roughness: 0.95, vertexColors: true })
  const mud = new Color(0.5, 0.42, 0.34), path = new Color(1.15, 0.98, 0.8)
  const g = ground({
    radius: R, height, material: soil, bottom: -1.7, tile: 3.2, segments: 130,
    rimMaterial: new MeshStandardMaterial({ map: tex('soil'), normalMap: tex('soil_n', 1, false), roughness: 1, color: 0x7a5c44, side: DoubleSide }),
    tint: (x, z, _y, c) => {
      c.lerp(path, (1 - smooth(0.5, 2.2, Math.abs(Math.hypot(x, z) - 7.2))) * 0.5 * fbm2(x * 0.5, z * 0.5, 2) * 2)
      c.lerp(mud, 1 - smooth(-0.1, 0.7, shore(x, z)))
    },
  })
  group.add(g.group)

  // --- Water ---
  const wet = new MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.8, normalMap: tex('water_n', 3, false), normalScale: vec2(0.16) })
  patch(wet, 'stroom', (s) => {
    s.uniforms.uTime = clock
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvNormalMapUv += vec2(uTime * 0.008, uTime * 0.05);')
  })
  const pond = new Mesh(new CircleGeometry(R * 0.9, 72).rotateX(-Math.PI / 2), wet)
  pond.position.y = WATER
  pond.receiveShadow = true
  group.add(pond)

  // --- Rotswand met waterval ---
  const stone = new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), roughness: 0.85, color: 0x7d8170 })
  const boulders: [number, number, number, number, number][] = [
    [-7.9, 1.0, -5.0, 1.7, 1], [-5.1, 0.9, -7.9, 1.6, 2], [-8.4, 2.4, -6.6, 1.5, 3], [-6.7, 2.3, -8.5, 1.5, 4], [-7.6, 1.2, -7.6, 2.0, 5],
    [-9.6, 1.2, -4.0, 1.1, 6], [-3.6, 0.7, -9.2, 1.1, 7], [-6.4, 0.0, -4.3, 0.75, 8], [-4.5, 0.0, -6.6, 0.7, 9], [-1.2, 0.0, -5.6, 0.6, 10], [-1.6, 0.05, 0.6, 0.45, 11], [-5.9, 0.0, 3.0, 0.5, 12],
  ]
  for (const [x, y, z, s, seed] of boulders) {
    const m = shaded(new Mesh(rock(seed + 40, 3), stone))
    m.position.set(x, y, z)
    m.scale.set(s * 1.1, s * 1.05, s)
    m.rotation.y = seed * 1.7
    group.add(m)
  }
  {
    const n = 26, W = 1.5, p: number[] = [], uv: number[] = [], ix: number[] = []
    const from = new Vector3(-6.75, 3.15, -6.75), out = new Vector3(1, 0, 1).normalize(), side = new Vector3(1, 0, -1).normalize()
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const o = t < 0.15 ? t * 3 : 0.45 + 1.05 * Math.sqrt((t - 0.15) / 0.85)
      const y = t < 0.15 ? from.y - t * 0.6 : lerp(from.y - 0.09, WATER, ((t - 0.15) / 0.85) ** 1.05)
      for (let k = 0; k <= 8; k++) {
        const s = (k / 8 - 0.5) * W * (1 + t * 0.35)
        const b = 0.12 * Math.cos((k / 8 - 0.5) * Math.PI)
        p.push(from.x + out.x * (o + b) + side.x * s, y, from.z + out.z * (o + b) + side.z * s)
        uv.push(k / 8, t)
        if (i < n && k < 8) {
          const q = i * 9 + k
          ix.push(q, q + 9, q + 1, q + 1, q + 9, q + 10)
        }
      }
    }
    const fg = new BufferGeometry()
    fg.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
    fg.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
    fg.setIndex(ix)
    const noise = `float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }`
    const fall = new Mesh(fg, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uTime: clock, uLight },
      vertexShader: 'varying vec2 vU; void main() { vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vU; uniform float uTime, uLight; ${noise}
        void main() { float y = sqrt(vU.y) * 7.0 - uTime * 2.6;
          float a = n(vec2(vU.x * 16.0, y)) * 0.6 + n(vec2(vU.x * 38.0, y * 1.9)) * 0.4;
          float e = smoothstep(0.0, 0.16, vU.x) * smoothstep(1.0, 0.84, vU.x);
          float k = smoothstep(0.22, 0.75, a + vU.y * 0.2);
          gl_FragColor = vec4(mix(vec3(0.5, 0.62, 0.62), vec3(0.93, 0.97, 0.98), k) * uLight, e * (0.3 + 0.65 * k)); }`,
    }))
    fall.renderOrder = 5
    const foam = new Mesh(new CircleGeometry(1.5, 40).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: clock, uLight },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vP; uniform float uTime, uLight; ${noise}
        void main() { float d = length(vP) / 1.5; float a = n(vP * 7.0 - normalize(vP + 0.001) * uTime * 1.6) * 0.6 + n(vP * 17.0 - normalize(vP + 0.001) * uTime * 2.4) * 0.4;
          gl_FragColor = vec4(vec3(0.92, 0.97, 0.97) * uLight, smoothstep(0.35 + d * 0.35, 0.7 + d * 0.3, a) * (1.0 - d) * 1.1); }`,
    }))
    foam.position.set(-5.65, WATER + 0.02, -5.65)
    foam.renderOrder = 4
    group.add(fall, foam)
  }

  // --- Bomen langs de rand; de voorkant blijft open ---
  const trees: [number, number, number, number, number][] = [
    [-11, 0.4, 8.6, 3, 1], [-9.8, 6.2, 7.4, 11, 0.9], [0.6, -11, 9.2, 7, 1.05], [7.4, -8.9, 8, 19, 1], [11.4, -2.6, 7.2, 23, 0.9],
  ]
  for (const [x, z, h, seed, c] of trees) {
    const t = jungleTree(seed, h, c)
    t.position.set(x, height(x, z), z)
    group.add(t)
  }
  for (const [x, z, h, seed] of [[3.6, -10.8, 4.6, 5], [10.2, -6.2, 4.0, 6], [-11.6, -3.4, 4.4, 8], [-7.4, 9.6, 3.6, 9], [11.6, 3.2, 3.4, 12]] as const) {
    const t = palm(seed, h)
    t.position.set(x, height(x, z), z)
    group.add(t)
  }

  // --- Onderbegroeiing: hoog aan de rand, laag op het pad van de dieren ---
  const open = (x: number, z: number) => shore(x, z) > 0.35 && Math.hypot(x + 7, z + 7) > 2.6 && !trees.some(([a, b]) => Math.hypot(x - a, z - b) < 0.7)
  const lane = (x: number, z: number) => smooth(1.0, 2.3, Math.abs(Math.hypot(x, z) - 7.2))
  const vary = (c: Color, q: () => number) => c.setRGB(0.72 + q() * 0.45, 0.78 + q() * 0.4, 0.65 + q() * 0.4)
  const frond = cards('fern', 0xeaf0c8, 0.05, 0.8)
  for (const [seed, n] of [[1, 90], [2, 80]]) {
    group.add(shaded(scatter(fern(seed), frond.mat, n, R - 0.5, 60 + seed, height, (x, z, q) =>
      open(x, z) && q() < lane(x, z) * 0.85 && fbm2(x * 0.4 + 3, z * 0.4, 2) > 0.4 ? 0.55 + q() * 0.75 : 0, { color: vary, tilt: 0.2 }), frond.depth))
  }
  const leafMat = sway(evenLight(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.42 })), 0.05, 1.1, 1.5)
  for (const [seed, n, L] of [[3, 34, 1.7], [4, 60, 0.85]]) {
    group.add(shaded(scatter(bigLeaf(seed, 8, L), leafMat, n, R - 0.6, 70 + seed, height, (x, z, q) => {
      const front = x + z > 9 && L > 1
      return open(x, z) && !front && q() < lane(x, z) && (Math.hypot(x, z) > 8.6 || L < 1 || shore(x, z) < 1.4) ? 0.7 + q() * 0.6 : 0
    }, { color: vary, tilt: 0.15 })))
  }
  const blades = sway(evenLight(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 })), 0.06, 1.5, 0.5)
  const low = scatter(grassTuft(6, 14, 0.36, 0.2, new Color(0x2f4a1c), new Color(0x86a548)), blades, 1500, R - 0.2, 80, height, (x, z, q) =>
    shore(x, z) > 0.05 && q() < 0.25 + 0.75 * lane(x, z) ? 0.5 + q() * 0.8 : 0, { color: vary })
  low.receiveShadow = true
  const pebble = shaded(scatter(rock(12, 1), stone, 90, R - 0.4, 81, height, (x, z, q) => (Math.abs(shore(x, z)) < 0.5 ? 0.08 + q() ** 3 * 0.3 : q() < 0.12 ? 0.1 + q() * 0.12 : 0), { tilt: 1, sink: 0.3 }))
  group.add(low, pebble)

  // --- Blauwe vlinders ---
  const wing = new BufferGeometry()
  {
    const p: number[] = [], c: number[] = [], ix: number[] = []
    for (const s of [-1, 1]) for (const [z0, z1, w] of [[0.05, -0.02, 0.1], [-0.01, -0.08, 0.075]]) {
      const b = p.length / 3
      p.push(0, 0, z0, 0, 0, z1, s * w, 0, z0 + 0.025, s * w * 0.85, 0, z1 - 0.01)
      c.push(0.03, 0.05, 0.12, 0.03, 0.05, 0.12, 0.06, 0.32, 0.85, 0.05, 0.22, 0.7)
      ix.push(b, b + 1, b + 2, b + 1, b + 3, b + 2)
    }
    wing.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
    wing.setAttribute('normal', new BufferAttribute(new Float32Array(p.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3))
    wing.setAttribute('color', new BufferAttribute(new Float32Array(c), 3))
    wing.setIndex(ix)
  }
  const wings = evenLight(new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.35, metalness: 0.25 }))
  patch(wings, 'vlinder', (s) => {
    s.uniforms.uTime = clock
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float a = sin(uTime * 17.0 + instanceMatrix[3].x * 3.0) * 1.05 + 0.2; float w = abs(transformed.x); transformed.x *= cos(a); transformed.y += w * sin(a); }')
  })
  const flock = new InstancedMesh(wing, wings, 12)
  flock.frustumCulled = false
  group.add(flock)
  const homes = Array.from({ length: 12 }, () => [r() * TAU, 3 + r() * 6, r() * 40, 0.8 + r() * 1.2])

  // --- Dieren ---
  const actors: Actor[] = []
  const add = async (name: Parameters<typeof walker>[0], track: Track, pose: Actor['pose'], scale = 1) => {
    const w = await walker(name)
    w.scale.multiplyScalar(scale)
    actors.push({ w, track, pose })
    group.add(w)
  }
  const calm = { turnSmooth: 0.4, pivot: 45 }
  const drink = curve([[0, 1], [7, 1], [9.5, 0], [70, 0], [73, 1]], T)
  const roar = curve([[0, 0], [29, 0], [30.2, 1], [33.5, 1], [35, 0]], T)
  const duck = curve([[0, 0], [35, 0], [37, 0.45], [45, 0.45], [47, 0]], T)
  const munch = (a: number) => curve([[0, 1], [6 + a, 1], [7.5 + a, 0], [16, 0], [44 + a, 0], [47 + a, 1]], T)
  const flying = Promise.all([0, 1].map(() => swimmer('macaw')))
  await Promise.all([
    // De tijger drinkt, loopt naar zijn uitkijk en brult daar door het onweer heen
    add('tiger', new Track([
      { t: 0, p: [0.7, -3.6] }, { t: 10, p: [0.7, -3.6] }, { t: 14, p: [3.3, -5.7] }, { t: 18, p: [6.5, -5] }, { t: 22.4, p: [8.1, -1.6] }, { t: 26.4, p: [8.3, 1.9] },
      { t: 50, p: [8.3, 1.9] }, { t: 52.8, p: [6.4, 0.9] }, { t: 56.2, p: [5.6, -1.7] }, { t: 59.6, p: [3.6, -3.4] }, { t: 63, p: [0.7, -3.6] },
    ], T, calm), (t) => ({ graze: drink(t), headUp: roar(t) * 1.6, crouch: duck(t), tail: 1.2 })),
    // Gorillafamilie aan de voorkant
    add('gorilla', new Track([
      { t: 0, p: [1.0, 5.6] }, { t: 8, p: [1.0, 5.6] }, { t: 13, p: [3.9, 6.2] }, { t: 52, p: [3.9, 6.2] }, { t: 57, p: [1.0, 5.6] },
    ], T, calm), (t) => ({ graze: munch(0)(t) * 0.7, look: Math.sin(t * 0.4) * 0.3 })),
    add('gorilla', new Track([
      { t: 0, p: [3.4, 2.6] }, { t: 11, p: [3.4, 2.6] }, { t: 15.4, p: [5.3, 4.4] }, { t: 48, p: [5.3, 4.4] }, { t: 52.4, p: [3.4, 2.6] },
    ], T, calm), (t) => ({ graze: munch(2)(t) * 0.8, look: Math.sin(t * 0.5 + 2) * 0.3 }), 0.84),
    add('gorilla', new Track([
      { t: 0, p: [0.2, 3.4] }, { t: 4, p: [0.2, 3.4] }, { t: 8.4, p: [2.0, 4.3] }, { t: 12, p: [2.0, 4.3] }, { t: 16.6, p: [3.9, 4.6] },
      { t: 55, p: [3.9, 4.6] }, { t: 59.4, p: [2.0, 4.3] }, { t: 65, p: [2.0, 4.3] }, { t: 69.4, p: [0.2, 3.4] },
    ], T, { turnSmooth: 0.3, pivot: 70 }), (t) => ({ look: Math.sin(t * 0.8 + 1) * 0.4 }), 0.5),
  ])
  const flight = loop([[6.2, 4.6, 0], [2.6, 4.0, 5.6], [-3.6, 4.8, 5.2], [-6.4, 5.4, -0.6], [-2.8, 4.9, -5.4], [3.8, 4.3, -5.2]], 10)
  const air: Sample = { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }
  const birds = await flying
  group.add(...birds)

  const weather = new Weather({ kind: 'rain', radius: R - 0.1, top: 9.5, height: (x, z) => Math.max(height(x, z), WATER), ...STORM })
  group.add(weather)

  const o = new Object3D(), next = new Vector3()
  const flutter = (i: number, t: number, v: Vector3) => {
    const [a, d, ph, y] = homes[i], q = t * 0.22 + ph
    const x = Math.cos(a) * d + Math.sin(q * 1.3) * 1.6 + Math.sin(q * 3.7) * 0.4, z = Math.sin(a) * d + Math.cos(q) * 1.6 + Math.cos(q * 4.1) * 0.4
    return v.set(x, Math.max(height(x, z), WATER) + y + Math.sin(q * 5.3) * 0.3, z)
  }
  return {
    group, radius: R, bottom: -1.7,
    sun: { dir: new Vector3(-0.35, 0.85, 0.5), color: 0xfff0cc, intensity: 3.3 },
    env: { name: 'studio', intensity: 0.62 },
    sky: { top: new Color(0x9fc2bd), horizon: new Color(0xdde5cf), ground: new Color(0x8b9a78) },
    camera: { from: [13, 9.5, 17], to: [-0.6, 1.1, -0.6] },
    sound: { bed: 'jungle', volume: 0.8, cues: [
      { name: 'macaw', at: 3, every: T / 2, volume: 0.6 }, { name: 'gorilla', at: 9, every: T, volume: 0.7 }, { name: 'tiger', at: 29.8, every: T, volume: 0.9 },
      { name: 'gorilla', at: 58, every: T, volume: 0.6 },
      { name: 'rain', at: STORM.at, every: STORM.every, volume: 0.8 },
      ...STORM.flashes.map((f, i) => ({ name: 'thunder', at: STORM.at + f + 0.5 + i * 0.4, every: STORM.every, volume: 0.9 - i * 0.15 })),
    ] },
    mood: weather.mood,
    update(t, dt) {
      for (const a of actors) moveActor(a, t, height)
      birds.forEach((b, i) => {
        flight.at(t - i * 0.42, air)
        b.position.copy(air.pos)
        b.position.y += i * 0.45
        b.position.x += i * 0.5
        b.rotation.set(-air.pitch, air.yaw, clamp(-air.turn * 0.5, -0.6, 0.6))
        // Slagen afwisselen met een korte glijvlucht
        b.stroke(dt, 2.6, 0.62 * (0.25 + 0.75 * smooth(-0.6, 0, Math.sin(t * 1.26 + i * 1.7))))
      })
      weather.update(t, group.userData.viewHeight as number | undefined)
      const wetness = weather.amount
      soil.roughness = 0.95 - wetness * 0.4
      uLight.value = Math.min(1.1, weather.mood.env)
      // Vlinders schuilen voor de regen
      for (let i = 0; i < 12; i++) {
        flutter(i, t, o.position)
        o.lookAt(flutter(i, t + 0.1, next))
        o.scale.setScalar(Math.max(0.001, 1.25 * (1 - smooth(0.1, 0.5, wetness))))
        o.updateMatrix()
        flock.setMatrixAt(i, o.matrix)
      }
      flock.instanceMatrix.needsUpdate = true
    },
  }
}
