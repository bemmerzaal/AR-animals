import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector3,
  type InstancedMesh, type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tex } from './assets'
import { lerp, rng, smooth, TAU } from './math'
import { evenLight, patch, sway, tube } from './nature'

/** Gebogen blad vanaf de oorsprong: `rise` is de hoek bij de steel, `droop` hoe ver het doorbuigt. */
function blade(o: {
  dir: number; rise: number; droop: number; length: number; width: number; from?: Vector3; steps?: number; fold?: number
  /** Omtrek per stukje, 0..1. Zonder vorm is het een rechte strook voor een bladkaart. */
  shape?: (t: number) => number
  tone?: [Color, Color]
}) {
  const n = o.steps ?? 5
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = []
  const p = (o.from ?? new Vector3()).clone()
  const cx = Math.cos(o.dir), cz = Math.sin(o.dir), sx = -cz, sz = cx
  const c = new Color()
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = o.rise - o.droop * t
    const w = (o.width / 2) * (o.shape?.(t) ?? 1)
    const nx = -Math.sin(a) * cx, ny = Math.cos(a), nz = -Math.sin(a) * cz
    for (const s of [-1, 0, 1]) {
      const dip = s ? w * (o.fold ?? 0.18) : 0
      pos.push(p.x + sx * w * s + nx * dip, p.y + ny * dip, p.z + sz * w * s + nz * dip)
      uv.push(0.5 + s * 0.5, t)
      // Normalen wijzen vooral omhoog, dan vangt een plant licht als geheel
      const v = new Vector3(nx - sx * s * 0.35, Math.abs(ny) + 0.35, nz - sz * s * 0.35).normalize()
      nor.push(v.x, v.y, v.z)
      if (o.tone) c.copy(o.tone[0]).lerp(o.tone[1], s ? t * 0.8 + 0.1 : 0.95)
      else c.setScalar(1)
      col.push(c.r, c.g, c.b)
    }
    if (i < n) {
      const k = i * 3
      idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3, k + 1, k + 2, k + 4, k + 2, k + 5, k + 4)
    }
    p.x += Math.cos(a) * cx * (o.length / n)
    p.y += Math.sin(a) * (o.length / n)
    p.z += Math.cos(a) * cz * (o.length / n)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  return g
}

/** Materiaal voor bladkaarten, met de bijbehorende schaduw. */
export function cards(name: string, color = 0xffffff, wind = 0.05, height = 2) {
  const mat = sway(evenLight(new MeshStandardMaterial({ map: tex(name), alphaTest: 0.4, side: DoubleSide, roughness: 0.72, vertexColors: true, color })), wind, 1.3, height)
  const depth = sway(new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: tex(name), alphaTest: 0.4, side: DoubleSide }), wind, 1.3, height)
  return { mat, depth }
}
export function shaded<T extends Mesh | InstancedMesh>(m: T, depth?: Material) {
  m.castShadow = m.receiveShadow = true
  if (depth) m.customDepthMaterial = depth
  return m
}

// ---------- Jungle ----------

/** Varen: rozet van bladkaarten. */
export function fern(seed: number, n = 11, L = 0.95) {
  const r = rng(seed)
  return mergeGeometries(Array.from({ length: n }, (_, i) => blade({
    dir: (i / n) * TAU + r() * 0.4, rise: 1.25 - r() * 0.3, droop: 1.3 + r() * 0.5, length: L * (0.75 + r() * 0.45), width: L * 0.34, steps: 4,
  })))!
}

/** Bananenplant of heliconia: grote bladeren op een steel. */
export function bigLeaf(seed: number, n = 8, L = 1.5) {
  const r = rng(seed)
  const dark = new Color(0x1f4416), light = new Color(0x7ba03c), stem = new Color(0x6d7a35)
  return mergeGeometries(Array.from({ length: n }, (_, i) => {
    const dir = i * 2.4 + r() * 0.5, up = 0.25 + (i / n) * 0.75
    const tone = 0.75 + r() * 0.5
    return blade({
      dir, rise: 1.0 + up * 0.35, droop: 1.35 + r() * 0.5, length: L * (0.75 + r() * 0.4), width: L * 0.34, steps: 9, fold: 0.26,
      shape: (t) => (t < 0.22 ? 0.05 : Math.sin(Math.PI * Math.min(1, (t - 0.2) / 0.8) ** 0.72) ** 0.75 + 0.012),
      tone: [dark.clone().multiplyScalar(tone), (r() < 0.2 ? stem : light).clone().multiplyScalar(tone)],
    })
  }))!
}

/** Palm met gebogen stam en hangende veren. */
export function palm(seed: number, H: number) {
  const r = rng(seed)
  const a = r() * TAU, lean = 0.5 + r() * 0.9
  const pts = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8
    return new Vector3(Math.cos(a) * lean * t * t, H * t - 0.1, Math.sin(a) * lean * t * t)
  })
  const trunk = tube(pts, pts.map((_, i) => 0.17 * (1 - 0.5 * (i / 8)) + (i ? 0 : 0.09)), 9, 1.4)
  const top = pts[8]
  const n = 17
  const leaves = mergeGeometries(Array.from({ length: n }, (_, i) => blade({
    dir: i * 2.4 + r() * 0.3, rise: lerp(-0.15, 1.35, i / n), droop: 1.5 + r() * 0.4, length: 2.5 + r() * 0.6, width: 0.85, from: top, steps: 6, fold: 0.3,
  })))!
  const leaf = cards('fern', 0xdfe6b0, 0.09, H + 1)
  const g = new Group()
  g.add(shaded(new Mesh(trunk, new MeshStandardMaterial({ map: tex('bark'), normalMap: tex('bark_n', 1, false), color: 0xb9a98c, roughness: 0.95 }))), shaded(new Mesh(leaves, leaf.mat), leaf.depth))
  return g
}

/** Woudreus: plankwortels, hoge stam, bladerdak van kaarten en lianen. */
export function jungleTree(seed: number, H: number, crown = 1) {
  const r = rng(seed)
  const wood: BufferGeometry[] = [], leaves: BufferGeometry[] = [], vines: BufferGeometry[] = []
  const lx = (r() - 0.5) * 0.9, lz = (r() - 0.5) * 0.9
  const pts = Array.from({ length: 12 }, (_, i) => {
    const t = i / 11
    return new Vector3(lx * t * t + Math.sin(t * 5 + seed) * 0.08, H * 0.74 * t - 0.2, lz * t * t + Math.cos(t * 4 + seed) * 0.08)
  })
  const R0 = H * 0.036
  wood.push(tube(pts, pts.map((_, i) => R0 * (1 - 0.45 * (i / 11))), 11, 0.8))
  const roots = 5 + Math.floor(r() * 2)
  for (let k = 0; k < roots; k++) {
    const a = (k / roots) * TAU + r() * 0.5, L = R0 * (3.4 + r() * 1.8)
    const q = [0, 0.3, 0.62, 1].map((t) => new Vector3(Math.cos(a) * (R0 * 0.5 + L * t), H * 0.17 * (1 - t) ** 2.2 - 0.12 * t, Math.sin(a) * (R0 * 0.5 + L * t)))
    wood.push(tube(q, [R0 * 0.55, R0 * 0.42, R0 * 0.3, R0 * 0.12], 6, 0.8))
  }
  const top = pts[11], center = top.clone().setY(H * 0.8)
  const cluster = (p: Vector3, s: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const g = blade({ dir: r() * TAU, rise: (r() - 0.35) * 1.1, droop: 0.5 + r() * 0.7, length: s, width: s, from: p.clone().add(new Vector3((r() - 0.5) * s, (r() - 0.35) * s * 0.6, (r() - 0.5) * s)), steps: 2, fold: 0.12 })
      const N = g.attributes.normal, P = g.attributes.position, C = g.attributes.color
      for (let j = 0; j < N.count; j++) {
        const v = new Vector3().fromBufferAttribute(P, j).sub(center)
        v.y = Math.abs(v.y) * 1.3 + 0.8
        v.normalize()
        N.setXYZ(j, v.x, v.y, v.z)
        // Binnenin en onderin is het bladerdak donkerder
        const k = 0.62 + 0.5 * smooth(H * 0.62, H * 0.98, P.getY(j))
        C.setXYZ(j, k, k, k * 0.95)
      }
      leaves.push(g)
    }
  }
  const arms = 7
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * TAU + r() * 0.6, L = H * (0.2 + r() * 0.13) * crown, start = pts[8 + (k % 4)]
    const q = Array.from({ length: 5 }, (_, i) => {
      const t = i / 4
      return new Vector3(start.x + Math.cos(a) * L * t, start.y + L * (0.55 * t + 0.25 * t * t), start.z + Math.sin(a) * L * t)
    })
    wood.push(tube(q, q.map((_, i) => R0 * 0.42 * (1 - 0.17 * i)), 6, 0.8))
    cluster(q[4], 1.5 * crown, 7)
    cluster(q[2], 1.2 * crown, 3)
    if (r() < 0.75) {
      const b = q[2 + Math.floor(r() * 2)], len = b.y * (0.45 + r() * 0.5), c = r() * TAU
      const v = Array.from({ length: 8 }, (_, i) => {
        const t = i / 7
        return new Vector3(b.x + Math.cos(c) * Math.sin(t * 2.6) * 0.3, b.y - len * t, b.z + Math.sin(c) * Math.sin(t * 2.2) * 0.3)
      })
      vines.push(tube(v, v.map(() => 0.02 + r() * 0.004), 5, 1.5))
      for (let i = 2; i < 8; i++) for (let j = 0; j < 2; j++) leaves.push(blade({ dir: r() * TAU, rise: 0.2, droop: 1.2, length: 0.3, width: 0.3, from: v[i], steps: 2 }))
    }
  }
  cluster(top.clone().setY(top.y + H * 0.13), 1.7 * crown, 8)
  const bark = new MeshStandardMaterial({ map: tex('bark'), normalMap: tex('bark_n', 1, false), color: 0xa9a08a, roughness: 0.95 })
  const leaf = cards('broad', 0xffffff, 0.06, H)
  const g = new Group()
  g.add(shaded(new Mesh(mergeGeometries(wood)!, bark)), shaded(new Mesh(mergeGeometries(leaves)!, leaf.mat), leaf.depth))
  if (vines.length) g.add(shaded(new Mesh(mergeGeometries(vines)!, new MeshStandardMaterial({ color: 0x5d5a35, roughness: 0.9 }))))
  return g
}

// ---------- Winterbos ----------

/** Spar in twee delen (stam, takken), zodat een heel bos in een paar tekenopdrachten past. */
export function spruceParts(seed: number, H: number) {
  const r = rng(seed)
  const pts = Array.from({ length: 6 }, (_, i) => new Vector3(Math.sin(i + seed) * 0.03, (H * i) / 5 - 0.15, Math.cos(i * 1.3 + seed) * 0.03))
  const trunk = tube(pts, pts.map((_, i) => H * 0.017 * (1 - 0.97 * (i / 5)) + 0.003), 7, 0.8)
  const arms: BufferGeometry[] = []
  const rows = Math.round(H * 3.7)
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1), y = lerp(H * 0.09, H * 0.97, t ** 0.9)
    const L = H * 0.235 * (1 - t) ** 0.8 + 0.2
    const n = Math.max(5, Math.round(8 - t * 3))
    for (let k = 0; k < n; k++) {
      const g = blade({ dir: (k / n) * TAU + i * 1.9 + r() * 0.35, rise: lerp(-0.02, 1.15, t ** 3) + (r() - 0.5) * 0.15, droop: 0.55 + r() * 0.25, length: L * (0.85 + r() * 0.35), width: L * lerp(0.8, 1, t), from: new Vector3(0, y, 0), steps: 3, fold: -0.16 })
      const P = g.attributes.position, C = g.attributes.color
      for (let j = 0; j < P.count; j++) {
        // Dicht bij de stam valt weinig licht
        const q = 0.5 + 0.55 * smooth(0, L * 0.75, Math.hypot(P.getX(j), P.getZ(j)))
        C.setXYZ(j, q, q, q * 1.02)
      }
      arms.push(g)
    }
  }
  return { trunk, arms: mergeGeometries(arms)! }
}

/** Kale berk met dunne twijgen. */
export function birch(seed: number, H: number) {
  const r = rng(seed)
  const thick: BufferGeometry[] = [], thin: BufferGeometry[] = []
  const grow = (p: Vector3, d: Vector3, len: number, rad: number, depth: number) => {
    const pts = [p.clone()], q = p.clone(), dir = d.clone(), steps = depth ? 4 : 9
    for (let i = 1; i <= steps; i++) {
      dir.x += (r() - 0.5) * (depth ? 0.3 : 0.1)
      dir.z += (r() - 0.5) * (depth ? 0.3 : 0.1)
      if (depth > 1) dir.y -= 0.12
      q.addScaledVector(dir.normalize(), len / steps)
      pts.push(q.clone())
    }
    ;(depth ? thin : thick).push(tube(pts, pts.map((_, i) => rad * (1 - 0.8 * (i / steps))), depth ? 4 : 8, 0.9))
    if (depth >= 3) return
    const kids = depth ? 3 : 12
    for (let k = 0; k < kids; k++) {
      const i = depth ? 1 + Math.floor(r() * (steps - 1)) : 3 + Math.floor((k / kids) * (steps - 3))
      const a = k * 2.4 + r()
      grow(pts[i], new Vector3(Math.cos(a), depth ? 0.5 : 1.0, Math.sin(a)).normalize(), len * (depth ? 0.55 : 0.27) * (1.1 - (depth ? 0 : 0.4 * (i / steps))), rad * (depth ? 0.55 : 0.32), depth + 1)
    }
  }
  grow(new Vector3(0, -0.15, 0), new Vector3((r() - 0.5) * 0.16, 1, (r() - 0.5) * 0.16).normalize(), H, H * 0.018, 0)
  const g = new Group()
  g.add(
    shaded(new Mesh(mergeGeometries(thick)!, new MeshStandardMaterial({ map: tex('birch'), roughness: 0.8 }))),
    shaded(new Mesh(mergeGeometries(thin)!, sway(new MeshStandardMaterial({ color: 0x5a4a44, roughness: 0.9 }), 0.04, 1.4, H))),
  )
  return g
}

/** Legt sneeuw op alles wat naar boven wijst. */
export const snowCap = <T extends Material>(m: T, from = 0.25, to = 0.6) => patch(m, `snowcap${from}${to}`, (s) => {
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN;')
    .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
      { vec3 un = objectNormal;
        #ifdef USE_INSTANCING
          un = mat3(instanceMatrix) * un;
        #endif
        vUpN = normalize(mat3(modelMatrix) * un); }`)
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vUpN;')
    .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.97), smoothstep(${from.toFixed(2)}, ${to.toFixed(2)}, normalize(vUpN).y + (diffuseColor.g - 0.3) * 0.25));`)
}) as T
