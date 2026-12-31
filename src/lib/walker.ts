import {
  Bone, MeshStandardMaterial, Object3D, Quaternion, Skeleton, SkinnedMesh, Vector3,
} from 'three'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { model } from './assets'
import { clamp, lerp, mod, smooth, TAU } from './math'

/**
 * Viervoeter op een vast skelet (zie tools/rig.py). De bewegingen worden live berekend:
 * de voet volgt een baan die past bij de echte snelheid, dus poten glijden niet over de grond.
 *
 * Botten: hips, spine, chest, neck1, neck2, head, tail1..3, trunk1..4 (olifant)
 * en per poot {fl,fr,bl,br}_{a,b,c,d}: schouder/heup, elleboog/knie, pols/hak, voet.
 */
export interface Pose {
  /** Meter per seconde. */
  speed: number
  /** Totaal afgelegde weg in meters. */
  dist: number
  turn?: number
  /** 0 = kop normaal, 1 = kop aan de grond. */
  graze?: number
  /** 0 = rechtop, 1 = diep sluipend. */
  crouch?: number
  /** Kop links/rechts, in radialen. */
  look?: number
  headUp?: number
  tail?: number
}

export interface Gait {
  /** Schouderhoogte in meters. */
  height: number
  /** Paslengte in lopen en in galop, als deel van de schouderhoogte. */
  walk: number
  run: number
  /** Snelheid waarbij lopen overgaat in galop (m/s). */
  shift: number
  /** Hoe ver de nek naar beneden kan bij grazen (radialen, verdeeld over nek en kop). */
  neckDrop: number
  headDrop: number
  /** Buiging van de rug in galop. Katten veel, zebra's weinig, olifanten niet. */
  flex: number
  lift: number
}

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0)
const LEGS = ['fl', 'fr', 'bl', 'br'] as const
type Leg = (typeof LEGS)[number]

// Faseverschuiving per poot
const WALK: Record<Leg, number> = { bl: 0, fl: 0.25, br: 0.5, fr: 0.75 }
const GALLOP: Record<Leg, number> = { bl: 0, br: 0.12, fl: 0.5, fr: 0.62 }

export class Walker extends Object3D {
  private bones: Record<string, Bone> = {}
  private rest: Record<string, Vector3> = {}
  private angle: Record<string, number> = {}
  private rootY: number
  readonly mesh: SkinnedMesh
  private q = new Quaternion()
  private seed = Math.random() * 100

  private constructor(src: Object3D, readonly gait: Gait, finish?: (m: MeshStandardMaterial) => void) {
    super()
    const o = cloneSkinned(src)
    let skin: SkinnedMesh | undefined
    o.updateMatrixWorld(true)
    o.traverse((c) => {
      if ((c as SkinnedMesh).isSkinnedMesh) skin = c as SkinnedMesh
    })
    if (!skin) throw new Error('Model zonder skelet')
    this.mesh = skin
    const mat = (skin.material as MeshStandardMaterial).clone()
    finish?.(mat)
    skin.material = mat
    skin.castShadow = skin.receiveShadow = true
    skin.frustumCulled = false

    for (const b of skin.skeleton.bones) {
      this.bones[b.name] = b
      this.rest[b.name] = b.getWorldPosition(new Vector3())
    }
    this.rootY = this.bones.hips.position.y
    this.add(o)
    this.scale.setScalar(gait.height / withers(skin, this.rest.chest.z))
    this.rotation.order = 'YXZ'
  }

  static async load(name: string, gait: Gait, finish?: (m: MeshStandardMaterial) => void) {
    const { scene } = await model(name)
    if (!scene.userData.flat) {
      flattenSkeleton(scene)
      scene.userData.flat = true
    }
    return new Walker(scene, gait, finish)
  }

  /** Alle botten hebben in rust rotatie nul, dus een hoek om X is altijd "voor/achter". */
  private bend(name: string, x: number, y = 0, z = 0) {
    const b = this.bones[name]
    if (!b) return
    b.quaternion.setFromAxisAngle(X, x)
    if (y) b.quaternion.premultiply(this.q.setFromAxisAngle(Y, y))
    if (z) b.quaternion.multiply(this.q.setFromAxisAngle(this.zAxis, z))
    this.angle[name] = x
  }
  private zAxis = new Vector3(0, 0, 1)

  pose(p: Pose, time: number) {
    const g = this.gait
    const H = this.rest.fl_a.y
    const unit = this.scale.y
    const t = time + this.seed
    // Draaien op de plek kost ook pasjes, anders schuiven de poten over de grond
    const pivot = Math.max(0, Math.abs(p.turn ?? 0) * 0.42 * g.height - p.speed)
    const speed = p.speed + pivot
    const moving = smooth(0.04, 0.35, speed)
    const run = smooth(g.shift * 0.7, g.shift * 1.25, p.speed)
    const crouch = p.crouch ?? 0
    const graze = p.graze ?? 0
    // Paslengte in modelmaat; bij slenteren korter
    const strideM = lerp(g.walk * lerp(0.55, 1, smooth(0, g.shift * 0.4, speed)), g.run, run) * g.height
    this.stride += ((strideM - this.stride) * 0.15) || 0
    const dt = time - this.lastTime
    this.lastTime = time
    const jump = dt < 0 || dt > 0.5
    const advance = p.dist - this.lastDist + (jump ? 0 : pivot * dt)
    this.lastDist = p.dist
    if (Math.abs(advance) < 5) this.phase += advance / Math.max(0.05, this.stride)
    // Een bijna gestrekt gewricht slaat snel om; 1,5% van een pas uitsmeren haalt de schok eruit
    this.ease = jump ? 1 : 1 - Math.exp(-Math.abs(advance) / (0.015 * Math.max(0.05, this.stride)) - dt * 20)
    const ph = this.phase
    const duty = lerp(0.64, 0.3, run)
    const reach = (this.stride * duty) / unit / 2

    const breathe = Math.sin(t * 1.7) * 0.004 * H
    const gallop = Math.sin(ph * TAU + 0.6)
    const bob = moving * lerp(Math.sin(ph * TAU * 2) * 0.012, gallop * 0.055, run) * H
    const drop = (crouch * 0.27 + moving * lerp(0.035, 0.01, run)) * H
    this.bones.hips.position.y = this.rootY + bob - drop + breathe
    const pitch = run * g.flex * 0.16 * Math.sin(ph * TAU - 0.9)
    const curl = run * g.flex * 0.34 * Math.sin(ph * TAU + 1.9)
    this.bend('hips', pitch - curl * 0.5, 0, moving * (1 - run) * Math.sin(ph * TAU) * 0.03)
    this.bend('spine', curl * 0.6, clamp((p.turn ?? 0) * 0.12, -0.2, 0.2))
    this.bend('chest', curl * 0.4 - pitch * 0.4, clamp((p.turn ?? 0) * 0.1, -0.16, 0.16))

    const body = pitch + curl * 0.5 - pitch * 0.4
    const nod = moving * lerp(Math.sin(ph * TAU * 2 + 1) * 0.035, gallop * 0.09, run)
    const chew = graze > 0.8 ? Math.sin(t * 5) * 0.03 : 0
    const nd = g.neckDrop * graze + crouch * 0.28 + run * 0.16 - (p.headUp ?? 0) * 0.22
    const look = p.look ?? Math.sin(t * 0.31) * 0.12 * (1 - run)
    const turn = clamp((p.turn ?? 0) * 0.15, -0.35, 0.35)
    this.bend('neck1', nd * 0.55 + nod - body * 0.5, look * 0.35 + turn)
    this.bend('neck2', nd * 0.45 - body * 0.3, look * 0.35 + turn * 0.6)
    this.bend('head', g.headDrop * graze - crouch * 0.24 - run * 0.1 - nod + chew - body * 0.2, look * 0.4)

    const wag = (p.tail ?? 1) * (Math.sin(t * 1.3) * 0.18 + Math.sin(t * 3.1) * 0.07)
    const lift = run * 0.75
    for (let i = 1; i <= 3; i++) {
      this.bend(`tail${i}`, lift * (i === 1 ? 1 : -0.25) + Math.sin(t * 0.9 - i) * 0.05, wag * i * 0.6 * (1 - run * 0.6))
    }
    for (let i = 1; i <= 4; i++) {
      this.bend(`trunk${i}`, Math.sin(t * 0.8 - i * 0.7) * 0.09 * i * 0.6 - graze * [0, 0.05, 0.1, -0.35, -0.7][i], Math.sin(t * 0.55 - i * 0.6) * 0.07 * i)
    }
    this.bend('ear_l', 0, Math.max(0, Math.sin(t * 1.4)) * 0.35)
    this.bend('ear_r', 0, -Math.max(0, Math.sin(t * 1.4)) * 0.35)

    this.updateMatrixWorld(true)
    this.inv.copy(this.matrixWorld).invert()
    for (const leg of LEGS) this.leg(leg, ph, duty, reach, moving, run, crouch, H)
  }

  private lastTime = -1e9
  private ease = 1
  private joint: Record<string, number> = {}
  private stride = 1
  private phase = Math.random()
  private lastDist = 0
  private inv = this.matrixWorld.clone()
  private a = new Vector3()

  private leg(leg: Leg, ph: number, duty: number, reach: number, moving: number, run: number, crouch: number, H: number) {
    const front = leg[0] === 'f'
    const r = this.rest
    const A = r[`${leg}_a`], B = r[`${leg}_b`], C = r[`${leg}_c`], D = r[`${leg}_d`]
    // Waar het heup- of schoudergewricht nu zit, in modelruimte
    const hip = this.bones[`${leg}_a`].getWorldPosition(this.a).applyMatrix4(this.inv)
    const u = mod(ph + lerp(WALK[leg], GALLOP[leg], run), 1)
    let dz: number, up = 0, fold = 0
    if (u < duty) dz = lerp(reach, -reach, u / duty)
    else {
      const k = (u - duty) / (1 - duty)
      // Begin en eind sluiten aan op de snelheid van de standfase; anders schokt de poot bij het afzetten
      const m = -Math.min((2 * (1 - duty)) / duty, 1.3) * reach
      const k2 = k * k, k3 = k2 * k
      dz = (2 * k3 - 3 * k2 + 1) * -reach + (k3 - 2 * k2 + k) * m + (3 * k2 - 2 * k3) * reach + (k3 - k2) * m
      const arc = 0.5 - 0.5 * Math.cos(TAU * Math.pow(k, 0.85))
      up = arc * H * this.gait.lift * lerp(1, 1.9, run)
      fold = arc
    }
    dz *= moving
    up *= moving
    fold *= moving
    // Voetdoel. In galop schuift het zwaartepunt van de baan onder het lijf.
    let fz = D.z + dz + (front ? 0.05 : -0.16) * H * run + (front ? crouch * 0.12 : -crouch * 0.02) * H
    let fy = D.y + up
    // Middenvoet: rustrichting, extra gebogen in de zwaai en bij afzet
    const restCD = Math.atan2(D.z - C.z, C.y - D.y)
    const swing = front ? -fold * lerp(0.75, 1.15, run) : -fold * lerp(0.35, 0.7, run)
    const push = -clamp(-dz / Math.max(reach, 1e-3)) * moving * lerp(0.16, 0.38, run)
    const lean = (dz / H) * 0.55
    const phi0 = restCD + swing + push + lean - (front ? crouch * -0.1 : crouch * 0.45)
    const lcd = Math.hypot(D.z - C.z, C.y - D.y)
    const l1 = Math.hypot(B.z - A.z, B.y - A.y), l2 = Math.hypot(C.z - B.z, C.y - B.y)
    const span = l1 + l2, limit = front ? 0.996 : 0.965
    // 1. De voet blijft binnen bereik van de hele poot
    let hz = hip.z - fz, hy = hip.y - fy
    const D0 = Math.hypot(hz, hy)
    const D1 = soft(D0, Math.hypot(D.z - A.z, A.y - D.y), (span + lcd) * (front ? 0.995 : 0.985))
    fz = hip.z - (hz *= D1 / D0)
    fy = hip.y - (hy *= D1 / D0)
    // 2. Knie of elleboog strekt nooit helemaal: de hak komt omhoog en vangt de rest op
    let cz = fz - Math.sin(phi0) * lcd, cy = fy + Math.cos(phi0) * lcd
    const d0 = Math.hypot(cz - hip.z, cy - hip.y)
    const d = Math.max(soft(d0, Math.hypot(C.z - A.z, A.y - C.y), span * limit), Math.abs(l1 - l2) * 1.05 + 1e-3)
    const toHip = Math.atan2(-hz, hy)
    const beta = Math.acos(clamp((lcd * lcd + D1 * D1 - d * d) / (2 * lcd * D1), -1, 1))
    const phi = d < d0 - 1e-6 ? toHip + (Math.sin(phi0 - toHip) < 0 ? -beta : beta) : phi0
    cz = fz - Math.sin(phi) * lcd
    cy = fy + Math.cos(phi) * lcd
    const vx = cz - hip.z, vy = cy - hip.y
    const base = Math.atan2(vx, -vy)
    const cos1 = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)
    // Knie wijst naar voren, elleboog naar achteren
    const s = front ? -1 : 1
    const th1 = base + s * Math.acos(cos1)
    const kz = hip.z + Math.sin(th1) * l1, ky = hip.y - Math.cos(th1) * l1
    const th2 = Math.atan2(hip.z + vx - kz, ky - (hip.y + vy))
    const r1 = Math.atan2(B.z - A.z, A.y - B.y), r2 = Math.atan2(C.z - B.z, B.y - C.y)
    // Hoeken in modelruimte omzetten naar draaiing ten opzichte van het bot erboven
    const parent = this.parentPitch(leg)
    const settle = (k: string, v: number) => (this.joint[leg + k] = lerp(this.joint[leg + k] ?? v, v, this.ease))
    const w1 = settle('a', -(th1 - r1)), w2 = settle('b', -(th2 - r2)), w3 = settle('c', -(phi - restCD))
    this.bend(`${leg}_a`, w1 - parent)
    this.bend(`${leg}_b`, w2 - w1)
    this.bend(`${leg}_c`, w3 - w2)
    this.bend(`${leg}_d`, -w3 * (1 - fold * 0.5) + fold * 0.5)
  }

  private parentPitch(leg: Leg) {
    const a = this.angle
    return leg[0] === 'f' ? a.hips + a.spine + a.chest : a.hips
  }
}

/** Loopt soepel naar `max` toe in plaats van abrupt te stoppen. De rusthouding blijft ongemoeid. */
function soft(d: number, rest: number, max: number) {
  max = Math.max(max, rest * 1.004)
  const from = Math.min(Math.max(max * 0.86, rest), max * 0.996)
  return d <= from ? d : from + (max - from) * (1 - Math.exp(-(d - from) / (max - from)))
}

/** Hoogte van de rug boven de borst: de schouderhoogte in modelmaat. */
function withers(skin: SkinnedMesh, z: number) {
  const p = skin.geometry.attributes.position
  let top = 0
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - z) < 0.03 && p.getY(i) > top) top = p.getY(i)
  return top
}

/** Zet een Blender-skelet om naar botten zonder eigen rustrotatie. */
export function flattenSkeleton(root: Object3D) {
  root.updateMatrixWorld(true)
  root.traverse((o) => {
    const m = o as SkinnedMesh
    if (!m.isSkinnedMesh) return
    const bones = m.skeleton.bones
    const pos = new Map(bones.map((b) => [b, b.getWorldPosition(new Vector3())]))
    for (const b of bones) {
      const parent = pos.get(b.parent as Bone)
      b.quaternion.identity()
      b.scale.setScalar(1)
      b.position.copy(pos.get(b)!)
      if (parent) b.position.sub(parent)
    }
    root.updateMatrixWorld(true)
    m.bind(new Skeleton(bones), m.matrixWorld)
  })
}
