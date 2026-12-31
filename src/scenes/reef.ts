import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CircleGeometry, Color, CylinderGeometry, DoubleSide,
  Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Points, PointsMaterial, ShaderMaterial, Vector3,
} from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { model, tex } from '../lib/assets'
import { clamp, fbm2, loop, rng, smooth, TAU, type Sample } from '../lib/math'
import {
  anemone, brainCoral, branchCoral, caustics, clock, ground, kelp, patch, rock, scatter, sponge, sway, tableCoral, underwater, vec2,
} from '../lib/nature'
import { swimmer } from '../lib/species'
import { SEA } from '../lib/species'
import { School, type Fish, type Swimmer } from '../lib/swimmer'
import type { World } from './world'

const R = 9
const TOP = 7.4

const height = (x: number, z: number) => {
  const d = Math.hypot(x + 2.2, z + 1.6)
  const mound = smooth(5.2, 0.6, d) * (1.5 + fbm2(x * 0.7, z * 0.7, 3) * 1.1)
  const side = smooth(3.2, 0.4, Math.hypot(x - 5.2, z - 3.4)) * 0.8
  return mound + side + (fbm2(x * 0.3 + 4, z * 0.3, 3) - 0.45) * 0.7
}

const sea = <T extends MeshStandardMaterial>(m: T, k = 0.9) => underwater(caustics(m, k))

export async function reef(): Promise<World> {
  const group = new Group()
  const sand = sea(new MeshStandardMaterial({ map: tex('sand'), normalMap: tex('sand_n', 1, false), normalScale: vec2(1.2), roughness: 0.95, vertexColors: true }), 0.7)
  const rim = new MeshStandardMaterial({ map: tex('sand'), normalMap: tex('sand_n', 1, false), color: 0xb79f77, roughness: 1, side: DoubleSide })
  const rocky = new Color(0.62, 0.55, 0.56)
  const g = ground({
    radius: R, height, material: sand, rimMaterial: rim, bottom: -1.5, tile: 3.4,
    tint: (_x, _z, y, c) => c.lerp(rocky, smooth(0.55, 1.5, y) * 0.8),
  })
  group.add(g.group)

  // --- Koraaltuin ---
  const skin = (color: number, rough = 0.75) => sea(new MeshStandardMaterial({
    map: tex('polyp', 2), normalMap: tex('polyp_n', 2, false), color, roughness: rough,
  }))
  const reefy = (x: number, z: number) => smooth(0.5, 1.4, height(x, z))
  const vary = (hue: number, spread: number, s: number, l: number) => (c: Color, q: () => number) =>
    c.setHSL((hue + (q() - 0.5) * spread + 1) % 1, s, l * (0.8 + q() * 0.4))
  const put = (m: ReturnType<typeof scatter>) => {
    m.castShadow = m.receiveShadow = true
    group.add(m)
  }
  const stone = sea(new MeshStandardMaterial({ map: tex('rock'), normalMap: tex('rock_n', 1, false), color: 0xa9938e, roughness: 0.95 }))
  put(scatter(rock(3), stone, 34, R - 1, 3, height, (x, z, q) => (q() < 0.15 + reefy(x, z) ? 0.22 + q() ** 2 * 0.75 : 0), { tilt: 0.8, sink: 0.35 }))
  put(scatter(branchCoral(1), skin(0xffffff), 46, R - 1.2, 41, height, (x, z, q) => (q() < reefy(x, z) ? 0.6 + q() * 0.85 : 0), { tilt: 0.4, color: vary(0.045, 0.09, 0.72, 0.52) }))
  put(scatter(branchCoral(8, 4, 0.42), skin(0xffffff), 34, R - 1.2, 42, height, (x, z, q) => (q() < reefy(x, z) + 0.03 ? 0.5 + q() * 0.7 : 0), { tilt: 0.4, color: vary(0.78, 0.14, 0.42, 0.55) }))
  put(scatter(brainCoral(4), skin(0xffffff), 22, R - 1.2, 43, height, (x, z, q) => (q() < reefy(x, z) + 0.06 ? 0.22 + q() ** 2 * 0.55 : 0), { tilt: 0.3, sink: 0.1, color: vary(0.16, 0.12, 0.42, 0.46) }))
  put(scatter(tableCoral(6), skin(0xffffff), 15, R - 2, 44, height, (x, z, q) => (q() < reefy(x, z) ? 0.6 + q() * 0.8 : 0), { tilt: 0.25, color: vary(0.1, 0.1, 0.4, 0.5) }))
  put(scatter(sponge(5), skin(0xffffff), 22, R - 1.4, 45, height, (x, z, q) => (q() < reefy(x, z) + 0.05 ? 0.6 + q() * 0.7 : 0), { tilt: 0.25, color: vary(0.12, 0.12, 0.7, 0.5) }))

  const fanGeo = new CircleGeometry(0.62, 4, Math.PI / 4).toNonIndexed()
  fanGeo.translate(0, 0.42, 0)
  const fan = sway(sea(new MeshStandardMaterial({ map: tex('fan'), alphaTest: 0.4, side: DoubleSide, roughness: 0.8 })), 0.05, 0.9, 0.8)
  put(scatter(fanGeo, fan, 26, R - 1.5, 46, height, (x, z, q) => (q() < reefy(x, z) + 0.02 ? 0.8 + q() * 1.1 : 0), { color: vary(0.9, 0.18, 0.62, 0.45) }))

  const weed = sway(sea(new MeshStandardMaterial({ color: 0x71813a, side: DoubleSide, roughness: 0.6 })), 0.32, 0.8, 1.6)
  const w = scatter(kelp(3, 1.5), weed, 70, R - 0.6, 47, height, (x, z, q) => (fbm2(x * 0.4 + 30, z * 0.4, 2) > 0.44 && reefy(x, z) < 0.7 ? 0.35 + q() * 0.75 : 0))
  w.castShadow = true
  group.add(w)

  const home = new Vector3(1.0, 0, 2.6)
  home.y = height(home.x, home.z)
  const tent = sway(sea(new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), 0.1, 1.5, 0.3)
  const nest = new Mesh(mergeVertices(rock(9)), stone)
  nest.position.set(home.x, home.y + 0.05, home.z)
  nest.scale.set(0.85, 0.5, 0.8)
  const an = new Mesh(anemone(2), tent)
  an.position.set(home.x, home.y + 0.38, home.z)
  an.scale.setScalar(1.6)
  nest.castShadow = nest.receiveShadow = an.receiveShadow = true
  group.add(nest, an)

  // --- Dieren ---
  const fin = (m: MeshStandardMaterial) => {
    sea(m, 0.55)
  }
  type Swim = { s: Swimmer; at: (t: number, o?: Sample) => Sample; beat: (v: number) => number; amp?: (v: number) => number }
  const swims: Swim[] = []
  // De scholen komen pas na de grote dieren; alvast ophalen scheelt een wachtrij
  for (const n of ['sardine', 'tang', 'clownfish']) void model(n).catch(() => {})
  const bait = new Vector3(2.6, 4.5, -0.6)
  const [shark, turtle, manta, manta2, d1, d2] = await Promise.all([
    swimmer('shark', fin), swimmer('turtle', fin), swimmer('manta', fin), swimmer('manta', fin, { length: 1.5 }),
    swimmer('dolphin', fin), swimmer('dolphin', fin, { length: 2.1 }),
  ])
  // De haai cirkelt en gaat elke ronde dwars door de school
  const sharkPath = loop([[7, 4, 2.6], [5.2, 4.3, 0.6], [2.6, 4.5, -0.6], [-0.4, 4.4, -2.2], [-4.6, 3.9, -4.2], [-7, 3.7, -0.8], [-5.4, 3.5, 3.8], [-0.8, 3.1, 6.2], [4.2, 3.5, 5.8]], 26)
  swims.push({ s: shark, at: sharkPath.at, beat: (v) => 0.35 + v * 0.17 })
  swims.push({ s: turtle, at: loop([[4.6, 2.2, 4.4], [0.6, 2.4, 5.4], [-3.6, 3.4, 3.2], [-3.2, 3.6, -0.4], [0.4, 3.1, -1.4], [4.2, 2.3, 0.6]], 38).at, beat: () => 0.42 })
  swims.push({ s: manta, at: loop([[-5.6, 5.6, -2.4], [-1.6, 6, -5.2], [3.8, 5.6, -4.8], [6.2, 5.4, 0], [2.4, 6, 3.6], [-3.6, 5.8, 3.2]], 34).at, beat: () => 0.3 })
  swims.push({ s: manta2, at: loop([[-5.2, 5.0, -1.6], [-1.6, 5.4, -4.2], [3.4, 5, -3.9], [5.2, 4.9, 0.2], [2, 5.4, 2.8], [-3.2, 5.2, 2.4]], 34, 0.93).at, beat: () => 0.36 })
  const pod: [number, number, number][] = [[7.4, 6.2, -2], [2, 6.7, -7], [-5.6, 6.2, -4.8], [-7.2, 5.4, 1.6], [-2.4, 6.4, 6.8], [5, 6.7, 5.2]]
  swims.push({ s: d1, at: loop(pod, 17).at, beat: (v) => 0.5 + v * 0.2 })
  swims.push({ s: d2, at: loop(pod.map(([x, y, z]) => [x * 0.86, y - 0.4, z * 0.86]), 17, 0.965).at, beat: (v) => 0.5 + v * 0.2 })
  swims.forEach((s) => group.add(s.s))

  const r = rng(77)
  const mk = (n: number, c: Vector3, spread: number): Fish[] => Array.from({ length: n }, () => ({
    p: new Vector3(c.x + (r() - 0.5) * spread, c.y + (r() - 0.5) * spread, c.z + (r() - 0.5) * spread), v: new Vector3(r() - 0.5, 0, r() - 0.5), size: 0.8 + r() * 0.4,
  }))
  const silver = (m: MeshStandardMaterial) => {
    m.metalness = 0.75
    m.roughness = 0.28
    sea(m, 0.6)
  }
  const bally = mk(420, bait, 2)
  const tangs = mk(34, new Vector3(-2, 3, -1.5), 2)
  const clowns = mk(7, home.clone().setY(home.y + 0.9), 0.6)
  const [ball, tang, clown] = await Promise.all([
    School.load('sardine', { ...SEA.tang, length: 0.24, amp: 0.13, finish: silver }, bally),
    School.load('tang', { ...SEA.tang, finish: fin }, tangs),
    School.load('clownfish', { ...SEA.clownfish, finish: fin }, clowns),
  ])
  group.add(ball, tang, clown)
  const seeds = bally.map(() => [r(), r(), r(), r()])

  // --- Water ---
  const surf = new MeshPhysicalMaterial({
    color: 0x9fdcea, roughness: 0.08, transparent: true, opacity: 0.32, side: DoubleSide, normalMap: tex('water_n', 3, false), normalScale: vec2(0.5), depthWrite: false,
  })
  patch(surf, 'surf', (s) => {
    s.uniforms.uTime = clock
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvNormalMapUv += vec2(uTime * 0.02, uTime * 0.013);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y += 0.07 * sin(position.x * 1.3 + uTime * 1.2) + 0.06 * sin(position.z * 1.7 - uTime);')
  })
  const disc = new Mesh(new CircleGeometry(R, 96).rotateX(-Math.PI / 2), surf)
  disc.position.y = TOP
  const volume = new ShaderMaterial({
    transparent: true, depthWrite: false, side: BackSide,
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
      void main() { vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV; uniform float uA;
      void main() { float h = clamp((vP.y + 3.7) / 7.4, 0.0, 1.0); float f = abs(dot(vN, vV));
        gl_FragColor = vec4(mix(vec3(0.01, 0.13, 0.2), vec3(0.1, 0.5, 0.62), h), uA * mix(0.55, 1.0, f));
        #include <colorspace_fragment>
      }`,
    uniforms: { uA: { value: 0.62 } },
  })
  const wall = new Mesh(new CylinderGeometry(R, R, TOP, 96, 1, true), volume)
  wall.position.y = TOP / 2
  wall.renderOrder = -1
  const glass = new Mesh(wall.geometry, new MeshPhysicalMaterial({ color: 0x86cfe0, roughness: 0.05, transparent: true, opacity: 0.09, depthWrite: false }))
  glass.position.y = TOP / 2
  glass.renderOrder = 5
  disc.renderOrder = 6
  group.add(wall, disc, glass)

  // Zonnestralen
  const rays = new Group()
  const rayMat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { uTime: clock },
    vertexShader: 'varying vec2 vU; varying float vS; void main() { vU = uv; vS = modelMatrix[3].x * 3.0 + position.z * 0.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec2 vU; uniform float uTime;
      void main() { float a = smoothstep(0.0, 0.5, vU.x) * smoothstep(1.0, 0.5, vU.x) * vU.y * vU.y;
        float n = 0.55 + 0.45 * sin(vU.x * 21.0 + uTime * 0.5) * sin(vU.x * 9.0 - uTime * 0.33);
        gl_FragColor = vec4(vec3(0.55, 0.9, 1.0), a * n * 0.13); }`,
  })
  for (let i = 0; i < 7; i++) {
    const q = new BufferGeometry()
    const w0 = 0.5 + r() * 0.5, w1 = w0 * 2.1, x = (r() - 0.5) * 10, z = (r() - 0.5) * 9, a = r() * Math.PI
    const cx = Math.cos(a), cz = Math.sin(a), dx = 1.6
    q.setAttribute('position', new BufferAttribute(new Float32Array([
      x - cx * w0, TOP, z - cz * w0, x + cx * w0, TOP, z + cz * w0, x + dx - cx * w1, 0.8, z - cz * w1, x + dx + cx * w1, 0.8, z + cz * w1,
    ]), 3))
    q.setAttribute('uv', new BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2))
    q.setIndex([0, 1, 2, 1, 3, 2])
    const m = new Mesh(q, rayMat)
    m.renderOrder = 4
    rays.add(m)
  }
  group.add(rays)

  // Bellen en zwevend stof
  const N = 240
  const bp = new Float32Array(N * 3), bs = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * (R - 0.5)
    bp.set([Math.cos(a) * d, r() * TOP, Math.sin(a) * d], i * 3)
    bs[i] = i < 90 ? 0.05 + r() * 0.06 : 0.018 + r() * 0.022
  }
  // Bellen komen uit twee vaste plekken in het rif
  for (let i = 0; i < 90; i++) {
    const s = i % 2 ? [-2.4, -1.2] : [5.1, 3.2]
    bp[i * 3] = s[0] + (r() - 0.5) * 0.5
    bp[i * 3 + 2] = s[1] + (r() - 0.5) * 0.5
  }
  const bg = new BufferGeometry()
  bg.setAttribute('position', new BufferAttribute(bp, 3))
  bg.setAttribute('aS', new BufferAttribute(bs, 1))
  const bm = new PointsMaterial({ color: 0xe8fbff, transparent: true, depthWrite: false })
  const k = { value: 500 }
  patch(bm, 'bub', (s) => {
    s.uniforms.uK = k
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aS; uniform float uK; varying float vB;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvB = step(0.045, aS); gl_PointSize = uK * aS * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / gl_Position.w;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vB;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0; if (d > 1.0) discard;
          float ringA = smoothstep(0.55, 0.95, d) * 0.7 + smoothstep(0.3, 0.0, length(q - vec2(-0.16, -0.18))) * 0.8;
          gl_FragColor.a = mix(0.4 * (1.0 - d), ringA, vB); }`)
  })
  const bubbles = new Points(bg, bm)
  bubbles.frustumCulled = false
  bubbles.renderOrder = 3
  group.add(bubbles)

  const sample: Sample = { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }
  const want = new Vector3(), away = new Vector3()
  const place = (s: Swim, t: number, dt: number) => {
    const q = s.at(t, sample)
    s.s.position.copy(q.pos)
    s.s.rotation.set(-q.pitch, q.yaw, clamp(-q.turn * 0.7, -0.6, 0.6))
    s.s.stroke(dt, s.beat(q.speed), undefined, clamp(q.turn * 0.8, -1, 1))
  }

  return {
    group, radius: R, bottom: -1.5,
    sun: { dir: new Vector3(0.35, 1, 0.3), color: 0xd6f6ff, intensity: 1.9 },
    env: { name: 'onderwater', intensity: 0.9 },
    sky: { top: new Color(0x2f8fa8), horizon: new Color(0x0f5a76), ground: new Color(0x06263a) },
    camera: { from: [8.5, 5.6, 13.5], to: [0, 3.1, 0] },
    // De haai gaat elke 26 seconden door de school, de dolfijnen doen 17 seconden over een rondje
    sound: {
      bed: 'reef', volume: 1,
      cues: [{ name: 'shark', at: 3.4, every: 26, volume: 0.9 }, { name: 'dolphin', at: 9, every: 17, volume: 0.8 }, { name: 'swim', at: 13, every: 19, volume: 0.6 }],
    },
    update(t, dt) {
      for (const s of swims) place(s, t, dt)

      // Bal van kleine vis: draait rond en breekt open waar de haai komt
      bally.forEach((f, i) => {
        const [a, b, c, e] = seeds[i]
        const th = a * TAU + t * (0.55 + 0.25 * e), ph = Math.acos(2 * b - 1), rr = 1.25 * Math.cbrt(0.25 + 0.75 * c) * (1 + 0.12 * Math.sin(t * 0.7 + a * 9))
        want.set(bait.x + Math.sin(ph) * Math.cos(th) * rr * 1.2 + Math.sin(t * 0.2) * 0.5, bait.y + Math.cos(ph) * rr * 0.85, bait.z + Math.sin(ph) * Math.sin(th) * rr * 1.2)
        away.copy(want).sub(shark.position)
        const d = away.length()
        if (d < 3) want.addScaledVector(away.normalize(), (3 - d) * 1.1)
        away.copy(want).sub(f.p)
        const step = away.multiplyScalar(Math.min(1, dt * 3.4))
        if (step.length() > dt * 5) step.setLength(dt * 5)
        f.p.add(step)
        if (dt > 0) f.v.lerp(step.divideScalar(dt), Math.min(1, dt * 9))
      })
      ball.sync(dt, 3.2)

      tangs.forEach((f, i) => {
        const a = t * 0.16 + i * 0.045 + (i % 5) * 0.05
        want.set(-2.2 + Math.cos(a) * (2.7 + (i % 4) * 0.22), 2.5 + Math.sin(a * 2 + i) * 0.35 + (i % 6) * 0.13, -1.4 + Math.sin(a) * (2.4 + (i % 3) * 0.3))
        away.copy(want).sub(f.p)
        f.p.addScaledVector(away, Math.min(1, dt * 2))
        f.v.lerp(away.multiplyScalar(2), Math.min(1, dt * 4))
      })
      tang.sync(dt, 1.7)

      clowns.forEach((f, i) => {
        const a = t * (0.5 + i * 0.07) + i * 2.1
        want.set(home.x + Math.sin(a) * (0.42 + 0.05 * i), home.y + 0.92 + Math.sin(a * 1.7 + i) * 0.13 + (i % 3) * 0.1, home.z + Math.sin(a * 0.8 + i * 1.3) * 0.5)
        away.copy(want).sub(f.p)
        f.p.addScaledVector(away, Math.min(1, dt * 2.5))
        f.v.lerp(away.setY(away.y * 0.4).multiplyScalar(2.5), Math.min(1, dt * 4))
      })
      clown.sync(dt, 2.4)

      for (let i = 0; i < N; i++) {
        const b = i < 90
        bp[i * 3 + 1] += dt * (b ? 0.7 + bs[i] * 5 : 0.03)
        if (b) bp[i * 3] += Math.sin(t * 3 + i) * dt * 0.08
        if (bp[i * 3 + 1] > TOP - 0.05) bp[i * 3 + 1] = b ? height(bp[i * 3], bp[i * 3 + 2]) : 0.4
      }
      bg.attributes.position.needsUpdate = true
      k.value = ((group.userData.viewHeight as number) ?? 1000) / 2
    },
  }
}

