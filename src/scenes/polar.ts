import {
  BufferAttribute, BufferGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, Points, PointsMaterial, Vector3,
} from 'three'
import { tex } from '../lib/assets'
import { clamp, curve, fbm2, noise2, rng, smooth, TAU, Track, type Key, type Sample } from '../lib/math'
import { caustics, clock, ground, patch, underwater, vec2 } from '../lib/nature'
import { swimmer, walker } from '../lib/species'
import type { World } from './world'

const R = 11
const DEEP = -5.2
const T = 40

/** IJsschots: grillige omtrek, sneeuwdek boven, blauw ijs onder water. */
function floe(seed: number, r0: number, thick: number, above: number) {
  const n = 72, rings = 14
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = []
  const edge = (a: number) => r0 * (0.74 + 0.5 * fbm2(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3 + seed * 2, 3))
  const rows: { k: number; y: (a: number, x: number, z: number) => number; c: [number, number, number] }[] = []
  for (let i = 0; i <= rings; i++) {
    const k = i / rings
    rows.push({ k, y: (_a, x, z) => above + (fbm2(x * 0.9 + seed, z * 0.9, 3) - 0.4) * 0.34 * (1 - k ** 6), c: [1, 1, 1] })
  }
  rows.push({ k: 1.015, y: () => above * 0.55, c: [0.82, 0.93, 1] })
  rows.push({ k: 0.97, y: () => 0.02, c: [0.55, 0.8, 0.94] })
  rows.push({ k: 1.03, y: () => -thick * 0.25, c: [0.42, 0.78, 0.9] })
  rows.push({ k: 0.8, y: (a) => -thick * (0.7 + 0.3 * noise2(a * 3 + seed, 2)), c: [0.25, 0.6, 0.78] })
  rows.push({ k: 0, y: () => -thick, c: [0.16, 0.45, 0.65] })
  rows.forEach((row, i) => {
    for (let s = 0; s <= n; s++) {
      const a = (s / n) * TAU, e = edge(a) * row.k
      const x = Math.cos(a) * e, z = Math.sin(a) * e
      pos.push(x, row.y(a, x, z), z)
      uv.push(x / 3, z / 3 + (i > rings ? i * 0.2 : 0))
      col.push(...row.c)
      if (i < rows.length - 1 && s < n) {
        const k = i * (n + 1) + s
        idx.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1)
      }
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export async function polar(): Promise<World> {
  const group = new Group()
  const r = rng(5)
  const bed = (x: number, z: number) => DEEP + fbm2(x * 0.3, z * 0.3, 4) * 1.3
  const g = ground({
    radius: R, height: bed, bottom: DEEP - 1.1, tile: 4, segments: 70,
    material: underwater(caustics(new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), color: 0x5e7480, roughness: 1, vertexColors: true }), 0.7, 0.12)),
    rimMaterial: new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), color: 0x56646c, roughness: 1, side: DoubleSide }),
  })
  group.add(g.group)

  // --- Water ---
  const swell = (x: number, z: number, t: number) => 0.09 * Math.sin(x * 0.8 + t * 1.1) + 0.07 * Math.sin(z * 1.1 - t * 0.9)
  const wavePos = { value: new Vector3(0, 0, 0) } // x, z, kracht
  const top = new CircleGeometry(R, 128)
  // Fijner net, zodat de golven rond lopen
  const wg = new BufferGeometry()
  {
    const p: number[] = [], u: number[] = [], ix: number[] = [], rr = 48, ss = 128
    for (let i = 0; i <= rr; i++) for (let s = 0; s <= ss; s++) {
      const a = (s / ss) * TAU, d = (i / rr) * R
      p.push(Math.cos(a) * d, 0, Math.sin(a) * d)
      u.push(Math.cos(a) * d / 5, Math.sin(a) * d / 5)
      if (i < rr && s < ss) {
        const k = i * (ss + 1) + s
        ix.push(k, k + 1, k + ss + 1, k + 1, k + ss + 2, k + ss + 1)
      }
    }
    wg.setAttribute('position', new BufferAttribute(new Float32Array(p), 3))
    wg.setAttribute('normal', new BufferAttribute(new Float32Array(p.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
    wg.setAttribute('uv', new BufferAttribute(new Float32Array(u), 2))
    wg.setIndex(ix)
  }
  top.dispose()
  const waterMat = new MeshPhysicalMaterial({
    color: 0x2a7189, roughness: 0.07, transparent: true, opacity: 0.44, normalMap: tex('water_n', 1, false), normalScale: vec2(0.35), side: DoubleSide, depthWrite: false,
  })
  patch(waterMat, 'polarwater', (s) => {
    s.uniforms.uTime = clock
    s.uniforms.uWave = wavePos
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uWave; varying float vCrest;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvNormalMapUv += vec2(uTime * 0.016, uTime * 0.011);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float d = distance(position.xz, uWave.xy); float w = uWave.z * exp(-d * d * 0.35);
          vCrest = w; transformed.y += 0.09 * sin(position.x * 0.8 + uTime * 1.1) + 0.07 * sin(position.z * 1.1 - uTime * 0.9) + w; }`)
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCrest;')
      .replace('#include <opaque_fragment>', `outgoingLight = mix(outgoingLight, vec3(0.9, 0.97, 1.0), smoothstep(0.2, 0.6, vCrest) * 0.6);
        #include <opaque_fragment>`)
  })
  const sea = new Mesh(wg, waterMat)
  sea.renderOrder = 4
  sea.receiveShadow = true
  const side = new Mesh(new CylinderGeometry(R, R, -DEEP - 0.4, 96, 1, true), new MeshPhysicalMaterial({
    color: 0x12495f, transparent: true, opacity: 0.34, roughness: 0.05, side: DoubleSide, depthWrite: false,
  }))
  side.position.y = (DEEP + 0.4) / 2 + 0.02
  side.renderOrder = 3
  group.add(sea, side)

  // --- IJs ---
  const ice = new MeshPhysicalMaterial({
    map: tex('snow'), normalMap: tex('snow_n', 1, false), vertexColors: true, roughness: 0.62, sheen: 0.4, sheenColor: new Color(0xcfe8ff), emissive: 0x16384a, emissiveIntensity: 0.25,
  })
  const floes: { m: Mesh; x: number; z: number; seed: number; heavy: number }[] = []
  const addFloe = (x: number, z: number, size: number, thick: number, above: number, seed: number, heavy = 1) => {
    const m = new Mesh(floe(seed, size, thick, above), ice)
    m.position.set(x, 0, z)
    m.castShadow = m.receiveShadow = true
    group.add(m)
    floes.push({ m, x, z, seed, heavy })
    return m
  }
  addFloe(-4.6, -4.4, 5.0, 2.2, 0.62, 3, 0.05)
  const raft = addFloe(2.9, 2.2, 1.9, 0.5, 0.24, 7, 1)
  ;[[7.6, -3.4, 1.5], [-1.4, 5.9, 1.2], [6.6, 6.2, 0.9], [-6.4, 4.4, 1.35], [2.9, -6.6, 1.3], [8.8, 1.4, 0.75], [-3.6, 8.4, 0.7], [0.7, 8.8, 0.55], [4.7, -4.4, 0.6], [-8.6, 1.7, 0.7]]
    .forEach(([x, z, s], i) => addFloe(x, z, s, 0.35 + s * 0.2, 0.16 + r() * 0.1, 20 + i * 3))
  // Ruggen van opgestuwd ijs
  for (let i = 0; i < 7; i++) {
    const a = -2.6 + i * 0.24, d = 7.1 + r() * 0.8
    const s = 0.5 + r() * 0.75
    const m = new Mesh(floe(60 + i, s, s * 0.8, s * 1.25), ice)
    m.position.set(Math.cos(a) * d, 0.55, Math.sin(a) * d)
    m.rotation.set((r() - 0.5) * 0.7, r() * 6, (r() - 0.5) * 0.7)
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }

  // --- Dieren ---
  const wet = (m: MeshStandardMaterial) => {
    m.roughness = Math.min(m.roughness, 0.42)
    underwater(m)
  }
  const [bear, o1, o2, o3, seal] = await Promise.all([
    walker('polarbear'), swimmer('orca', wet), swimmer('orca', wet, { length: 4.4 }), swimmer('orca', wet, { length: 3.6 }), swimmer('seal'),
  ])
  group.add(bear, o1, o2, o3)
  const sealSpot = new Group()
  seal.rotation.y = 2.4
  sealSpot.add(seal)
  sealSpot.position.set(0, 0.27, 0)
  raft.add(sealSpot)

  const bearTrack = new Track([
    { t: 0, p: [-6.6, -5.6] }, { t: 3, p: [-6.6, -5.6] }, { t: 7.8, p: [-2.9, -5.9] }, { t: 11.4, p: [-1.9, -3.4] }, { t: 23, p: [-1.9, -3.4] },
    { t: 27.6, p: [-5.2, -2.4] }, { t: 30.4, p: [-7.0, -3.6] }, { t: 33.6, p: [-6.6, -5.6] },
  ], T, { turnSmooth: 0.4, pivot: 50 })
  const bearLook = curve([[14, 0], [17, 1], [22, 1], [25, 0]], T)

  // De orka's duiken samen op de schots af (golf op t=14), omcirkelen haar en eentje springt (t=29)
  const base: Key[] = [
    { t: 0, p: [-7.4, -2.6, 5.6] }, { t: 4, p: [-3.8, -1.5, 7.6] }, { t: 8, p: [-0.6, -2.6, 8.0] }, { t: 11, p: [-0.6, -1.5, 5.6] }, { t: 13.4, p: [1.6, -0.95, 3.6] },
    { t: 15.4, p: [4.2, -2.3, 1.0] }, { t: 18.5, p: [7.0, -2.6, -2.2] }, { t: 22, p: [3.6, -2.4, -4.6] }, { t: 25.5, p: [1.4, -3.4, -2.0] },
    { t: 28, p: [4.4, -2.7, 4.6] }, { t: 32, p: [1.6, -2.0, 8.0] }, { t: 36, p: [-4.6, -2.8, 7.4] },
  ]
  const leap: Key[] = [
    { t: 0, p: [-8.6, -2.6, 3.4] }, { t: 5, p: [-5.4, -1.9, 6.8] }, { t: 9, p: [-2.2, -2.4, 6.9] }, { t: 12, p: [-0.9, -1.4, 4.0] }, { t: 14, p: [1.0, -1.1, 2.2] },
    { t: 16.2, p: [4.4, -2.4, -0.4] }, { t: 20, p: [8.2, -3.2, 2.0] }, { t: 24, p: [7.2, -4.1, 6.0] }, { t: 27.2, p: [5.0, -3.4, 7.6] }, { t: 28.4, p: [3.3, -0.2, 7.9] },
    { t: 29.15, p: [1.9, 1.75, 7.7] }, { t: 29.9, p: [0.5, -0.1, 7.3] }, { t: 31, p: [-1.4, -3.0, 6.6] }, { t: 35.5, p: [-7.2, -3.4, 4.6] },
  ]
  const pod = [
    { s: o1, tr: new Track(base, T), lag: 0 },
    { s: o2, tr: new Track(base.map((k) => ({ t: k.t, p: [k.p[0] - 1.4, (k.p[1] as number) - 0.35, (k.p[2] as number) - 1.7] as [number, number, number] })), T), lag: 0.5 },
    { s: o3, tr: new Track(leap, T, { turnSmooth: 0.4 }), lag: 0 },
  ]
  const wave = curve([[0, 0], [12.2, 0], [14.2, 0.55], [16.6, 0], [28.2, 0], [28.6, 0.3], [29.6, 0.2], [30.2, 0.55], [32, 0]], T)

  // --- Opspattend water en sneeuw ---
  const N = 420, S = 240
  const sp = new Float32Array((N + S) * 3).fill(-90), life = new Float32Array(N + S)
  const vel = Array.from({ length: N }, () => new Vector3())
  for (let i = 0; i < S; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * R
    sp.set([Math.cos(a) * d, r() * 7, Math.sin(a) * d], (N + i) * 3)
    life[N + i] = 0.5
  }
  const pg = new BufferGeometry()
  pg.setAttribute('position', new BufferAttribute(sp, 3))
  pg.setAttribute('aL', new BufferAttribute(life, 1))
  const pm = new PointsMaterial({ color: 0xffffff, transparent: true, depthWrite: false })
  const k = { value: 500 }
  patch(pm, 'spray', (s) => {
    s.uniforms.uK = k
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aL; uniform float uK; varying float vL;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvL = aL; gl_PointSize = uK * (aL == 0.5 ? 0.05 : 0.1 + 0.16 * (1.0 - aL)) * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / gl_Position.w;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vL;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n{ float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor.a = (1.0 - smoothstep(0.2, 1.0, d)) * min(vL, 0.75); }')
  })
  const spray = new Points(pg, pm)
  spray.frustumCulled = false
  spray.renderOrder = 7
  group.add(spray)
  let next = 0
  const burst = (x: number, z: number, n: number, force: number) => {
    for (let i = 0; i < n; i++) {
      next = (next + 1) % N
      const a = Math.random() * TAU, o = Math.random() * 0.7
      sp.set([x + Math.cos(a) * o, 0.05, z + Math.sin(a) * o], next * 3)
      vel[next].set(Math.cos(a) * force * 0.45 * Math.random(), force * (0.4 + Math.random() * 0.8), Math.sin(a) * force * 0.45 * Math.random())
      life[next] = 1
    }
  }

  const sample: Sample = { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }
  const lastY = pod.map(() => -9)
  const iceTop = (x: number, z: number) => 0.62 + (fbm2((x + 4.6) * 0.9 + 3, (z + 4.4) * 0.9, 3) - 0.4) * 0.34
  let waveX = 0, waveZ = 0
  return {
    group, radius: R, bottom: DEEP - 1.1,
    sun: { dir: new Vector3(-0.75, 0.55, 0.5), color: 0xffeedd, intensity: 3.1 },
    env: { name: 'dawn', intensity: 0.8 },
    sky: { top: new Color(0x86a9c4), horizon: new Color(0xe3dfe0), ground: new Color(0x8fa7b6) },
    camera: { from: [10, 6.4, 16.5], to: [0, -1.1, 0.6] },
    sound: {
      bed: 'polar', volume: 0.8,
      cues: [
        { name: 'blow', at: 3.6, every: T, volume: 0.6 }, { name: 'orca', at: 7.5, every: T, volume: 0.45 }, { name: 'wave', at: 12, every: T, volume: 0.9 },
        { name: 'seal', at: 17.2, every: T, volume: 0.6 }, { name: 'bear', at: 20, every: T, volume: 0.5 }, { name: 'orca', at: 24, every: T, volume: 0.4 },
        { name: 'blow', at: 28.2, every: T, volume: 0.8 }, { name: 'splash', at: 29.95, every: T, volume: 1 },
      ],
    },
    update(t, dt) {
      const b = bearTrack.at(t, sample)
      bear.position.set(b.pos.x, iceTop(b.pos.x, b.pos.z), b.pos.z)
      bear.rotation.y = b.yaw
      bear.pose({ speed: b.speed, dist: b.dist, turn: b.turn, headUp: bearLook(t) * 0.8, graze: 0.18 * (1 - bearLook(t)), tail: 0.2 }, t)

      pod.forEach(({ s, tr, lag }, i) => {
        const q = tr.at(t - lag, sample)
        s.position.copy(q.pos)
        s.rotation.set(-q.pitch, q.yaw, clamp(-q.turn * 0.5, -0.5, 0.5))
        s.stroke(dt, 0.3 + q.speed * 0.13, undefined, clamp(q.turn, -1, 1))
        if (dt > 0) {
          const y = q.pos.y
          if (i === 2 && lastY[i] < -0.7 && y >= -0.7) burst(q.pos.x, q.pos.z, 90, 3.4)
          if (i === 2 && lastY[i] > -0.5 && y <= -0.5) burst(q.pos.x, q.pos.z, 170, 4.6)
          // Uitademen bij het oppervlak
          if (i < 2 && y > -1.25 && Math.random() < dt * 9) burst(q.pos.x + Math.sin(q.yaw) * 1.4, q.pos.z + Math.cos(q.yaw) * 1.4, 4, 2.4)
          lastY[i] = y
        }
      })
      const tt = ((t % T) + T) % T
      const lead = tt > 22 ? o3.position : o1.position
      waveX += (lead.x - waveX) * Math.min(1, dt * 6)
      waveZ += (lead.z - waveZ) * Math.min(1, dt * 6)
      const force = wave(t)
      wavePos.value.set(waveX, waveZ, force)

      for (const f of floes) {
        const e = 0.6
        const at = (x: number, z: number) => swell(x, z, t) + force * Math.exp(-((x - waveX) ** 2 + (z - waveZ) ** 2) * 0.35)
        const y = at(f.x, f.z) * f.heavy
        f.m.position.y += (y - f.m.position.y) * Math.min(1, dt * 5)
        const rx = ((at(f.x, f.z + e) - at(f.x, f.z - e)) / (2 * e)) * -0.9 * f.heavy, rz = ((at(f.x + e, f.z) - at(f.x - e, f.z)) / (2 * e)) * 0.9 * f.heavy
        f.m.rotation.x += (-rx - f.m.rotation.x) * Math.min(1, dt * 4)
        f.m.rotation.z += (rz - f.m.rotation.z) * Math.min(1, dt * 4)
      }
      const scare = smooth(11.5, 13.5, tt) * (1 - smooth(20, 23, tt))
      sealSpot.position.x += (-Math.sin(tt * 0.9) * 0.12 * scare - sealSpot.position.x) * Math.min(1, dt * 2)
      seal.stroke(dt, 0.25 + scare * 0.9, 0.03 + scare * 0.1, Math.sin(t * (0.5 + scare)) * (0.4 + scare * 0.5))

      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue
        life[i] = Math.max(0, life[i] - dt * 0.75)
        vel[i].y -= 6.5 * dt
        sp[i * 3] += vel[i].x * dt
        sp[i * 3 + 1] += vel[i].y * dt
        sp[i * 3 + 2] += vel[i].z * dt
        if (sp[i * 3 + 1] < -0.1) life[i] = 0
      }
      for (let i = N; i < N + S; i++) {
        sp[i * 3 + 1] -= dt * (0.35 + (i % 7) * 0.03)
        sp[i * 3] += dt * (0.25 + 0.1 * Math.sin(t + i))
        if (sp[i * 3 + 1] < 0) {
          const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * R
          sp.set([Math.cos(a) * d, 7, Math.sin(a) * d], i * 3)
        }
      }
      pg.attributes.position.needsUpdate = true
      pg.attributes.aL.needsUpdate = true
      k.value = ((group.userData.viewHeight as number) ?? 1000) / 2
    },
  }
}
