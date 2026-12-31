import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion,
  RGBADepthPacking, ShaderChunk, SphereGeometry, Vector2, Vector3, type Material,
} from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { tex } from './assets'
import { clamp, fbm2, lerp, noise2, rng, smooth, TAU } from './math'

/** Eén klok voor alle wind-, water- en stromingsshaders. */
export const clock = { value: 0 }
/** Windkracht van het weer; 1 is een gewone dag. */
export const gust = { value: 1 }

/** Bladeren en gras houden aan beide kanten dezelfde belichting; anders wordt de achterkant zwart. */
export const evenLight = <T extends Material>(m: T) => patch(m, 'even', (s) => {
  s.fragmentShader = s.fragmentShader.replace(
    '#include <normal_fragment_begin>',
    ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'),
  )
}) as T

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }

export function patch(m: Material, key: string, fn: (s: Shader) => void) {
  const prev = m.onBeforeCompile
  const prevKey = m.customProgramCacheKey?.() ?? ''
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r)
    fn(s as unknown as Shader)
  }
  m.customProgramCacheKey = () => prevKey + key
  return m
}

/** Buigt alles boven de grond mee met wind of stroming. */
export function sway(m: Material, amount: number, speed: number, height: number) {
  return patch(m, `sway${amount}${speed}${height}`, (s) => {
    s.uniforms.uTime = clock
    s.uniforms.uGust = gust
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime, uGust;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 wo = vec3(0.0);
          #ifdef USE_INSTANCING
            wo = instanceMatrix[3].xyz;
          #endif
          float k = clamp(position.y / ${height.toFixed(3)}, 0.0, 1.4); k *= k;
          float w = sin(uTime * ${speed.toFixed(3)} + wo.x * 0.9 + wo.z * 0.7) + 0.5 * sin(uTime * ${(speed * 2.3).toFixed(3)} + wo.x * 2.1 - wo.z * 1.7);
          w = w * (0.5 + 0.5 * uGust) + (uGust - 1.0) * 0.8;
          transformed.x += w * k * ${amount.toFixed(3)};
          transformed.z += cos(uTime * ${(speed * 0.8).toFixed(3)} + wo.z) * k * ${(amount * 0.6).toFixed(3)};
        }`,
      )
  })
}

/** Lichtlijnen van de golven, geprojecteerd van boven. `uLocal` houdt ze vast aan de wereld, ook als die gedraaid is. */
export function caustics<T extends Material>(m: T, strength = 0.9, scale = 0.16): T {
  patch(m, `caustic${strength}${scale}`, (s) => {
    s.uniforms.uTime = clock
    s.uniforms.uCaus = { value: tex('caustics', 1, false) }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCausP; varying vec3 vCausN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        {
          vec4 cp = vec4(transformed, 1.0); vec3 cn = objectNormal;
          #ifdef USE_INSTANCING
            cp = instanceMatrix * cp; cn = mat3(instanceMatrix) * cn;
          #endif
          vCausP = cp.xyz + vec3(modelMatrix[3].x, 0.0, modelMatrix[3].z) * 0.0;
          vCausN = normalize(mat3(modelMatrix) * cn);
        }`,
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform sampler2D uCaus; varying vec3 vCausP; varying vec3 vCausN;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec2 cuv = vCausP.xz * ${scale.toFixed(3)} + vCausP.y * 0.05;
          float c1 = texture2D(uCaus, cuv + vec2(uTime * 0.018, uTime * 0.011)).r;
          float c2 = texture2D(uCaus, cuv * 1.31 + vec2(-uTime * 0.014, uTime * 0.017)).r;
          float cc = min(c1, c2) * 2.2;
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.75, 0.97, 1.0) * cc * ${strength.toFixed(3)} * smoothstep(-0.1, 0.7, vCausN.y);
        }`,
      )
  })
  return m
}

/** Kleurt weg in blauw naarmate iets verder van de kijker in het water zit. Afstand is in wereldmeters. */
export const water = { color: new Color(0x0d5a78), density: { value: 0.038 }, scale: { value: 1 } }
export function underwater<T extends Material>(m: T): T {
  patch(m, 'uw', (s) => {
    s.uniforms.uWC = { value: water.color }
    s.uniforms.uWD = water.density
    s.uniforms.uWS = water.scale
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uWC; uniform float uWD; uniform float uWS;')
      .replace(
        '#include <opaque_fragment>',
        `{
          float d = length(vViewPosition) / uWS;
          float inWater = min(d, 34.0);
          vec3 ab = exp(-vec3(1.9, 0.75, 0.5) * uWD * inWater * 0.6);
          outgoingLight = outgoingLight * ab + uWC * (1.0 - exp(-uWD * inWater));
        }
        #include <opaque_fragment>`,
      )
  })
  return m
}

export type HeightFn = (x: number, z: number) => number

/** Ronde bodemplaat met reliëf en een zichtbare doorsnede aan de rand. */
export function ground(opts: {
  radius: number; height: HeightFn; material: Material; rimMaterial: Material; bottom: number; segments?: number; tile?: number
  tint?: (x: number, z: number, y: number, c: Color) => void
}) {
  const { radius: R, height, bottom } = opts
  const seg = opts.segments ?? 110
  const rings = seg, sectors = Math.round(seg * 2.2)
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = []
  const c = new Color()
  const tile = opts.tile ?? 5
  for (let r = 0; r <= rings; r++) {
    const rr = R * Math.pow(r / rings, 0.8)
    for (let s = 0; s <= sectors; s++) {
      const a = (s / sectors) * TAU
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr
      const y = height(x, z)
      pos.push(x, y, z)
      uv.push(x / tile, z / tile)
      c.set(1, 1, 1)
      opts.tint?.(x, z, y, c)
      col.push(c.r, c.g, c.b)
      if (r < rings && s < sectors) {
        const i = r * (sectors + 1) + s
        idx.push(i, i + 1, i + sectors + 1, i + 1, i + sectors + 2, i + sectors + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const top = new Mesh(g, opts.material)
  top.receiveShadow = true

  const rp: number[] = [], ru: number[] = [], ri: number[] = [], rn: number[] = []
  const levels = 6
  for (let s = 0; s <= sectors; s++) {
    const a = (s / sectors) * TAU
    const x = Math.cos(a) * R, z = Math.sin(a) * R
    const y = height(x, z)
    for (let l = 0; l <= levels; l++) {
      const t = l / levels
      const inset = 1 - 0.22 * t * t - 0.03 * noise2(s * 0.35, l * 1.3) * (l ? 1 : 0)
      rp.push(x * inset, lerp(y, bottom, t), z * inset)
      ru.push((a * R) / tile, (y - lerp(y, bottom, t)) / tile)
      rn.push(Math.cos(a), -0.25, Math.sin(a))
      if (s < sectors && l < levels) {
        const i = s * (levels + 1) + l
        ri.push(i, i + levels + 1, i + 1, i + 1, i + levels + 1, i + levels + 2)
      }
    }
  }
  const rg = new BufferGeometry()
  rg.setAttribute('position', new BufferAttribute(new Float32Array(rp), 3))
  rg.setAttribute('normal', new BufferAttribute(new Float32Array(rn), 3))
  rg.setAttribute('uv', new BufferAttribute(new Float32Array(ru), 2))
  rg.setIndex(ri)
  const rim = new Mesh(rg, opts.rimMaterial)
  const out = new Group()
  out.add(top, rim)
  return { group: out, top, rim }
}

/** Pol gras: gebogen sprieten met kleurverloop. */
export function grassTuft(seed: number, blades: number, h: number, spread: number, base: Color, tip: Color) {
  const r = rng(seed)
  const pos: number[] = [], col: number[] = [], nor: number[] = [], idx: number[] = []
  const c = new Color()
  for (let b = 0; b < blades; b++) {
    const a = r() * TAU, d = r() * spread
    const x = Math.cos(a) * d, z = Math.sin(a) * d
    const lean = 0.15 + r() * 0.5, la = a + (r() - 0.5) * 1.6
    const H = h * (0.55 + r() * 0.6), w = 0.012 + r() * 0.012
    const fx = Math.cos(la + Math.PI / 2) * w, fz = Math.sin(la + Math.PI / 2) * w
    const tone = 0.8 + r() * 0.4
    const start = pos.length / 3
    for (let i = 0; i <= 3; i++) {
      const t = i / 3
      const off = lean * H * t * t
      const px = x + Math.cos(la) * off, pz = z + Math.sin(la) * off, py = H * t * (1 - 0.15 * lean * t)
      const k = 1 - t * 0.92
      pos.push(px - fx * k, py, pz - fz * k, px + fx * k, py, pz + fz * k)
      c.copy(base).lerp(tip, t).multiplyScalar(tone)
      col.push(c.r, c.g, c.b, c.r, c.g, c.b)
      nor.push(0, 1, 0, 0, 1, 0)
      if (i < 3) {
        const s = start + i * 2
        idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  return g
}

const tmp = new Object3D()
/** Strooit exemplaren over de bodem; `place` geeft schaal terug, of 0 om over te slaan. */
export function scatter(
  geo: BufferGeometry, mat: Material, count: number, R: number, seed: number, height: HeightFn,
  place: (x: number, z: number, r: () => number) => number, opts: { tilt?: number; sink?: number; color?: (c: Color, r: () => number) => void } = {},
) {
  const r = rng(seed)
  const m = new InstancedMesh(geo, mat, count)
  let n = 0
  const c = new Color()
  for (let tries = 0; tries < count * 12 && n < count; tries++) {
    const a = r() * TAU, d = Math.sqrt(r()) * R
    const x = Math.cos(a) * d, z = Math.sin(a) * d
    const s = place(x, z, r)
    if (s <= 0) continue
    tmp.position.set(x, height(x, z) - (opts.sink ?? 0) * s, z)
    tmp.rotation.set((r() - 0.5) * (opts.tilt ?? 0), r() * TAU, (r() - 0.5) * (opts.tilt ?? 0))
    tmp.scale.setScalar(s)
    tmp.updateMatrix()
    m.setMatrixAt(n, tmp.matrix)
    if (opts.color) {
      opts.color(c.set(1, 1, 1), r)
      m.setColorAt(n, c)
    }
    n++
  }
  m.count = n
  m.computeBoundingSphere()
  return m
}

/** Kei met breukvlakken. */
export function rock(seed: number, detail = 4, rough = 0.5) {
  const g = mergeVertices(new IcosahedronGeometry(1, detail * 3).deleteAttribute('uv').deleteAttribute('normal'))
  const p = g.attributes.position
  const r = rng(seed)
  const cuts = Array.from({ length: 9 }, () => ({
    n: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.62 + r() * 0.3,
  }))
  const v = new Vector3()
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const c of cuts) {
      const o = v.dot(c.n) - c.d
      if (o > 0) v.addScaledVector(c.n, -o * 0.9)
    }
    const n = fbm2(v.x * 2.2 + seed, v.y * 2.2 + v.z * 1.7, 4) - 0.47
    v.multiplyScalar(1 + n * rough)
    v.y *= 0.78
    p.setXYZ(i, v.x, v.y, v.z)
    uv[i * 2] = v.x * 0.45 + v.y * 0.2
    uv[i * 2 + 1] = v.z * 0.45 + v.y * 0.45
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/** Buis langs punten, met afnemende dikte. */
export function tube(pts: Vector3[], radii: number[], sides = 7, uvScale = 1) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = []
  const dir = new Vector3(), n = new Vector3(1, 0, 0), b = new Vector3(), q = new Vector3()
  let len = 0
  for (let i = 0; i < pts.length; i++) {
    dir.copy(pts[Math.min(i + 1, pts.length - 1)]).sub(pts[Math.max(i - 1, 0)]).normalize()
    if (i === 0 && Math.abs(dir.x) > 0.9) n.set(0, 0, 1)
    n.addScaledVector(dir, -n.dot(dir)).normalize()
    b.crossVectors(dir, n)
    if (i) len += pts[i].distanceTo(pts[i - 1])
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * TAU
      q.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a))
      pos.push(pts[i].x + q.x * radii[i], pts[i].y + q.y * radii[i], pts[i].z + q.z * radii[i])
      nor.push(q.x, q.y, q.z)
      uv.push((len * uvScale) / 1.2, s / sides)
      if (i < pts.length - 1 && s < sides) {
        const k = i * (sides + 1) + s
        idx.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  return g
}

/** Schermacacia: gespreide takken met een plat bladerdak. */
export function acacia(seed: number, H = 5) {
  const r = rng(seed)
  const wood: BufferGeometry[] = []
  const leaves: { p: Vector3; s: number }[] = []
  const grow = (p: Vector3, d: Vector3, len: number, rad: number, depth: number) => {
    const pts = [p.clone()], radii = [rad]
    const q = p.clone(), dir = d.clone()
    const steps = 5
    for (let i = 1; i <= steps; i++) {
      dir.x += (r() - 0.5) * 0.34
      dir.z += (r() - 0.5) * 0.34
      // Takken buigen naar het horizontale scherm toe
      dir.y += (0.92 * H - q.y > 0.5 ? 0.05 : -0.24)
      dir.normalize()
      q.addScaledVector(dir, len / steps)
      pts.push(q.clone())
      radii.push(rad * (1 - 0.42 * (i / steps)))
    }
    if (depth === 0) for (let i = 0; i < 2; i++) radii[i] *= i ? 1.12 : 1.7
    wood.push(tube(pts, radii, depth < 2 ? 9 : 5, 0.8))
    if (depth >= 3) {
      for (let i = 2; i <= steps; i++) leaves.push({ p: pts[i].clone(), s: 0.75 + r() * 0.6 })
      return
    }
    const kids = depth === 0 ? 4 : 3
    const a0 = r() * TAU
    for (let k = 0; k < kids; k++) {
      const a = a0 + (k / kids) * TAU + (r() - 0.5) * 0.7
      const out = depth === 0 ? 0.75 : 0.95
      const nd = new Vector3(Math.cos(a) * out, 0.75 - depth * 0.18, Math.sin(a) * out).lerp(dir, 0.3).normalize()
      grow(q.clone(), nd, len * (0.74 + r() * 0.16), radii[steps] * 0.72, depth + 1)
    }
  }
  grow(new Vector3(0, -0.15, 0), new Vector3((r() - 0.5) * 0.35, 1, (r() - 0.5) * 0.35).normalize(), H * 0.42, H * 0.036, 0)

  const card = new PlaneGeometry(1.15, 1.15)
  const cards: BufferGeometry[] = []
  const m = new Matrix4(), quat = new Quaternion(), e = new Object3D()
  const center = new Vector3(0, H * 0.72, 0)
  for (const l of leaves)
    for (let i = 0; i < 2; i++) {
      e.rotation.set(-Math.PI / 2 + (r() - 0.5) * 1.1, (r() - 0.5) * 1.1, r() * TAU)
      quat.setFromEuler(e.rotation)
      m.compose(l.p.clone().add(new Vector3((r() - 0.5) * 0.5, r() * 0.22, (r() - 0.5) * 0.5)), quat, new Vector3(l.s, l.s, l.s))
      const g = card.clone().applyMatrix4(m)
      const n = g.attributes.normal, pp = g.attributes.position
      for (let j = 0; j < 4; j++) {
        // Normalen vanuit het midden: het dak vangt licht als één volume
        const v = new Vector3().fromBufferAttribute(pp, j).sub(center).normalize()
        v.y = Math.abs(v.y) + 0.7
        v.normalize()
        n.setXYZ(j, v.x, v.y, v.z)
      }
      cards.push(g)
    }
  const bark = new MeshStandardMaterial({ map: tex('bark'), normalMap: tex('bark_n', 1, false), roughness: 0.95 })
  const leafMat = evenLight(new MeshStandardMaterial({
    map: tex('leaf'), alphaTest: 0.42, side: DoubleSide, roughness: 0.75, color: 0xe6e2b0,
  }))
  const g = new Group()
  const trunk = new Mesh(mergeGeometries(wood)!, bark)
  const crown = new Mesh(mergeGeometries(cards)!, leafMat)
  crown.customDepthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: tex('leaf'), alphaTest: 0.42, side: DoubleSide })
  trunk.castShadow = crown.castShadow = trunk.receiveShadow = crown.receiveShadow = true
  g.add(trunk, crown)
  return g
}

/** Termietenheuvel. */
export function mound(seed: number) {
  const g = new CylinderGeometry(0.12, 0.85, 1.9, 40, 40, false)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + 0.95
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const n = fbm2(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6 + y * 1.8, 4)
    const k = 0.55 + n * 0.95
    p.setXYZ(i, p.getX(i) * k + y * 0.1, y * (0.85 + n * 0.3), p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

// ---------- Rif ----------

export function branchCoral(seed: number, depth = 4, spread = 0.62) {
  const r = rng(seed)
  const parts: BufferGeometry[] = []
  const grow = (p: Vector3, d: Vector3, len: number, rad: number, k: number) => {
    const mid = p.clone().addScaledVector(d, len * 0.5).add(new Vector3((r() - 0.5) * 0.04, 0, (r() - 0.5) * 0.04))
    const end = p.clone().addScaledVector(d, len)
    const last = k === 0
    parts.push(tube([p, mid, end, end.clone().addScaledVector(d, rad * 0.8)], [rad, rad * 0.9, rad * 0.8, last ? 0.002 : rad * 0.5], 5, 2.5))
    if (last) return
    const n = 2 + (r() > 0.5 ? 1 : 0)
    for (let i = 0; i < n; i++) {
      const nd = d.clone().add(new Vector3((r() - 0.5) * 2 * spread, 0.18, (r() - 0.5) * 2 * spread)).normalize()
      grow(end, nd, len * (0.72 + r() * 0.25), rad * 0.78, k - 1)
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r()
    grow(new Vector3(0, -0.05, 0), new Vector3(Math.cos(a) * 0.7, 1, Math.sin(a) * 0.7).normalize(), 0.24, 0.05, depth - 1)
  }
  return mergeGeometries(parts)!
}

export function brainCoral(seed: number) {
  const g = new SphereGeometry(1, 56, 26, 0, TAU, 0, Math.PI * 0.55)
  const p = g.attributes.position
  const v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const w = fbm2(v.x * 2.6 + seed, v.z * 2.6 + v.y * 2, 3)
    const groove = Math.abs(Math.sin(w * 42))
    v.multiplyScalar(0.94 + 0.055 * Math.sqrt(groove) + (fbm2(v.x * 1.2 + seed, v.z * 1.2, 2) - 0.4) * 0.35)
    p.setXYZ(i, v.x, v.y * 0.75, v.z)
  }
  g.computeVertexNormals()
  return g
}

export function tableCoral(seed: number) {
  const n = 64, rings = 12
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  const layers = [0.05, -0.03]
  for (let l = 0; l < 2; l++)
    for (let i = 0; i <= rings; i++)
      for (let s = 0; s <= n; s++) {
        const a = (s / n) * TAU, t = i / rings
        const edge = 0.75 + 0.45 * fbm2(Math.cos(a) * 2 + seed, Math.sin(a) * 2, 3)
        const x = Math.cos(a) * t * edge, z = Math.sin(a) * t * edge
        const bump = l === 0 ? 0.05 * noise2(x * 16 + seed, z * 16) : 0
        pos.push(x, 0.5 + 0.13 * t * t + layers[l] * (1 - t * 0.8) + bump, z)
        uv.push(x * 2, z * 2)
        if (i < rings && s < n) {
          const k = l * (rings + 1) * (n + 1) + i * (n + 1) + s
          if (l === 0) idx.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1)
          else idx.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2)
        }
      }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  const stem = tube([new Vector3(0, -0.1, 0), new Vector3(0.02, 0.2, 0), new Vector3(0, 0.5, 0)], [0.2, 0.12, 0.34], 12)
  return mergeGeometries([g, stem])!
}

export function sponge(seed: number) {
  const r = rng(seed)
  const parts: BufferGeometry[] = []
  for (let i = 0; i < 6; i++) {
    const a = r() * TAU, d = r() * 0.16, h = 0.35 + r() * 0.55, w = 0.07 + r() * 0.04
    const x = Math.cos(a) * d, z = Math.sin(a) * d, lx = Math.cos(a) * 0.18 * h, lz = Math.sin(a) * 0.18 * h
    const P = (t: number) => new Vector3(x + lx * t, h * t - 0.05, z + lz * t)
    parts.push(tube([P(0), P(0.35), P(0.7), P(0.95), P(1), P(0.98), P(0.6)], [w * 0.8, w, w * 1.15, w * 1.2, w * 1.05, w * 0.82, w * 0.6], 14, 3))
  }
  return mergeGeometries(parts)!
}

export function anemone(seed: number, tentacles = 150) {
  const r = rng(seed)
  const parts: BufferGeometry[] = []
  for (let i = 0; i < tentacles; i++) {
    const t = Math.sqrt((i + 0.5) / tentacles), a = i * 2.39996
    const x = Math.cos(a) * t * 0.36, z = Math.sin(a) * t * 0.36
    const L = 0.2 + r() * 0.09, o = 0.1 + t * 0.5
    const p = (k: number) => new Vector3(x + Math.cos(a) * o * L * k * k * 1.6, 0.08 + L * k * (1 - 0.25 * k * t), z + Math.sin(a) * o * L * k * k * 1.6)
    const g = tube([p(0), p(0.35), p(0.7), p(0.95), p(1.05)], [0.016, 0.015, 0.0135, 0.018, 0.004], 5)
    const n = g.attributes.position.count
    const c = new Float32Array(n * 3)
    for (let j = 0; j < n; j++) {
      const k = Math.floor(j / 6) / 4
      const tip = smooth(0.6, 1, k)
      c.set([lerp(0.45, 0.95, tip), lerp(0.3, 0.62, tip), lerp(0.22, 0.72, tip)], j * 3)
    }
    g.setAttribute('color', new BufferAttribute(c, 3))
    parts.push(g)
  }
  return mergeGeometries(parts)!
}

/** Kelp of zeegras: lange linten. */
export function kelp(seed: number, H: number, n = 9) {
  const r = rng(seed)
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let b = 0; b < n; b++) {
    const a = r() * TAU, d = r() * 0.14, tw = r() * TAU, h = H * (0.6 + r() * 0.5), w = 0.035 + r() * 0.03
    const start = pos.length / 3, S = 10
    for (let i = 0; i <= S; i++) {
      const t = i / S
      const ang = tw + t * 1.6
      const x = Math.cos(a) * (d + t * 0.2), z = Math.sin(a) * (d + t * 0.2)
      const ww = w * Math.sin(Math.PI * clamp(t * 0.93 + 0.07)) * (1 + 0.25 * Math.sin(i * 2.2))
      pos.push(x - Math.cos(ang) * ww, h * t, z - Math.sin(ang) * ww, x + Math.cos(ang) * ww, h * t, z + Math.sin(ang) * ww)
      uv.push(0, t, 1, t)
      if (i < S) {
        const s = start + i * 2
        idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

export const vec2 = (x: number, y = x) => new Vector2(x, y)
