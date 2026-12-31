import {
  InstancedBufferAttribute, InstancedMesh, Mesh, MeshDepthMaterial, MeshStandardMaterial, Object3D,
  RGBADepthPacking, Vector3, type BufferGeometry, type Material,
} from 'three'
import { model } from './assets'
import { patch } from './nature'

/**
 * Zwemmers hebben geen skelet nodig: een golf door het lichaam oogt vloeiender.
 * Modellen kijken langs +Z, zijn 1 lang en staan met het midden op de oorsprong.
 */
export type Stroke = 'side' | 'dorsal' | 'ray' | 'turtle' | 'bird' | 'rest'

const BEND: Record<Stroke, string> = {
  // Vis en haai: staart slaat zijwaarts
  side: `float s = 0.5 - p.z; float a = uAmp * (0.10 + 0.90 * s * s);
    p.x += a * sin(ph - s * 5.2) - uTurn * s * s * 0.45;`,
  // Dolfijn en orka: staart slaat op en neer
  dorsal: `float s = 0.5 - p.z; float a = uAmp * (0.06 + 0.94 * s * s);
    p.y += a * sin(ph - s * 3.6); p.x -= uTurn * s * s * 0.35;`,
  // Manta: de vleugels golven van voor naar achter
  ray: `float w = abs(p.x); p.y += uAmp * w * w * 2.6 * sin(ph + p.z * 2.2 - w * 1.6);
    p.x *= 1.0 - uAmp * 0.35 * w * abs(sin(ph + p.z * 2.2 - w * 1.6));`,
  // Schildpad: voorflippers slaan, achterflippers sturen
  turtle: `float side = sign(p.x); float w = abs(p.x);
    float f = smoothstep(uBody, uBody + 0.26, w) * smoothstep(0.02, 0.14, p.z);
    float b = smoothstep(uBody * 0.45, uBody, w) * (1.0 - smoothstep(-0.34, -0.2, p.z));
    p.y += f * uAmp * 1.5 * (w - uBody) * 2.2 * (sin(ph - w * 2.0) + 0.15);
    p.z += f * uAmp * 1.1 * (w - uBody) * 1.8 * cos(ph - w * 2.0);
    p.y += b * uAmp * 0.12 * sin(ph * 0.5);`,
  // Vogel: de vleugels draaien om de schouder, de punten slepen na
  bird: `float side = p.x < 0.0 ? -1.0 : 1.0; float w = max(0.0, abs(p.x) - 0.05);
    float a = uAmp * (sin(ph - w * 1.8) + 0.25) - uTurn * side * 0.12;
    p.x -= side * w * (1.0 - cos(a)); p.y += w * sin(a) - (w > 0.0 ? 0.0 : uAmp * 0.03 * sin(ph));`,
  // Zeehond op het ijs: ademt en rekt zich
  rest: `float s = p.z + 0.5; p.y += uAmp * s * s * (0.5 + 0.5 * sin(ph)); p.x += uTurn * s * s * 0.3;`,
}

export interface Uniforms {
  uPhase: { value: number }
  uAmp: { value: number }
  uTurn: { value: number }
  uBody: { value: number }
}

function bend(m: Material, stroke: Stroke, u: Uniforms, instanced: boolean) {
  return patch(m, `swim-${stroke}-${instanced}`, (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uPhase, uAmp, uTurn, uBody;
        ${instanced ? 'attribute float aPhase;' : ''}
        vec3 swim(vec3 p) { float ph = uPhase${instanced ? ' + aPhase' : ''}; ${BEND[stroke]} return p; }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        {
          vec3 t1 = normalize(abs(objectNormal.y) < 0.9 ? cross(objectNormal, vec3(0.0, 1.0, 0.0)) : cross(objectNormal, vec3(1.0, 0.0, 0.0)));
          vec3 t2 = cross(objectNormal, t1);
          vec3 q0 = swim(position), q1 = swim(position + t1 * 0.004), q2 = swim(position + t2 * 0.004);
          vec3 nn = cross(q1 - q0, q2 - q0);
          objectNormal = normalize(dot(nn, objectNormal) < 0.0 ? -nn : nn);
        }`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = swim(position);')
  })
}

function prepare(src: Mesh, stroke: Stroke, u: Uniforms, instanced: boolean, finish: (m: MeshStandardMaterial) => void) {
  const mat = (src.material as MeshStandardMaterial).clone()
  bend(mat, stroke, u, instanced)
  finish(mat)
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  // De schaduwpas kent geen normalen; alleen de vertexbuiging telt daar
  bend(depth, stroke, u, instanced)
  return { mat, depth }
}

export const firstMesh = (o: Object3D) => {
  let m: Mesh | undefined
  o.traverse((c) => {
    if (!m && (c as Mesh).isMesh) m = c as Mesh
  })
  return m!
}

export interface SwimOpts {
  length: number
  stroke: Stroke
  amp: number
  body?: number
  finish?: (m: MeshStandardMaterial) => void
}

export class Swimmer extends Object3D {
  readonly u: Uniforms
  readonly mesh: Mesh
  private phase = Math.random() * 6

  private constructor(geo: BufferGeometry, src: Mesh, opts: SwimOpts) {
    super()
    this.u = { uPhase: { value: 0 }, uAmp: { value: opts.amp }, uTurn: { value: 0 }, uBody: { value: opts.body ?? 0.2 } }
    const { mat, depth } = prepare(src, opts.stroke, this.u, false, opts.finish ?? (() => {}))
    this.mesh = new Mesh(geo, mat)
    this.mesh.customDepthMaterial = depth
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.scale.setScalar(opts.length)
    this.rotation.order = 'YXZ'
    this.add(this.mesh)
  }

  static async load(name: string, opts: SwimOpts) {
    const src = firstMesh((await model(name)).scene)
    return new Swimmer(src.geometry, src, opts)
  }

  /** `beat` is het aantal slagen per seconde. */
  stroke(dt: number, beat: number, amp?: number, turn = 0) {
    this.phase += dt * beat * Math.PI * 2
    this.u.uPhase.value = this.phase
    if (amp !== undefined) this.u.uAmp.value = amp
    this.u.uTurn.value += (turn - this.u.uTurn.value) * Math.min(1, dt * 4)
  }
}

const UP = new Vector3(0, 1, 0)

export interface Fish {
  p: Vector3
  v: Vector3
  size: number
}

/** School die één model duizend keer tekent. De bewegingsregels geeft de scène mee. */
export class School extends InstancedMesh {
  readonly u: Uniforms
  readonly fish: Fish[]
  private o = new Object3D()

  private constructor(geo: BufferGeometry, src: Mesh, readonly opts: SwimOpts, fish: Fish[]) {
    const u: Uniforms = { uPhase: { value: 0 }, uAmp: { value: opts.amp }, uTurn: { value: 0 }, uBody: { value: 0.2 } }
    const { mat, depth } = prepare(src, opts.stroke, u, true, opts.finish ?? (() => {}))
    const g = geo.clone()
    const ph = new Float32Array(fish.length)
    for (let i = 0; i < ph.length; i++) ph[i] = (i * 2.399) % 6.283
    g.setAttribute('aPhase', new InstancedBufferAttribute(ph, 1))
    super(g, mat, fish.length)
    this.u = u
    this.fish = fish
    this.customDepthMaterial = depth
    this.castShadow = true
    this.frustumCulled = false
  }

  static async load(name: string, opts: SwimOpts, fish: Fish[]) {
    const src = firstMesh((await model(name)).scene)
    return new School(src.geometry, src, opts, fish)
  }

  sync(dt: number, beat: number) {
    this.u.uPhase.value += dt * beat * Math.PI * 2
    const { o } = this
    o.up.copy(UP)
    this.fish.forEach((f, i) => {
      o.position.copy(f.p)
      o.lookAt(f.p.x + f.v.x, f.p.y + f.v.y * 0.7, f.p.z + f.v.z)
      o.scale.setScalar(this.opts.length * f.size)
      o.updateMatrix()
      this.setMatrixAt(i, o.matrix)
    })
    this.instanceMatrix.needsUpdate = true
  }
}
