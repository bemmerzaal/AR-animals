import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, NormalBlending, Points, ShaderMaterial,
} from 'three'
import { mod, rng, smooth, TAU } from './math'
import { clock, gust, type HeightFn } from './nature'

export interface WeatherOpts {
  kind: 'rain' | 'snow'
  radius: number
  /** Hoogte waar druppels en vlokken beginnen. */
  top: number
  height: HeightFn
  /** Elke `every` seconden een bui, vanaf seconde `at`, `lasts` seconden lang. */
  every: number
  at: number
  lasts: number
  /** Zoveel valt er altijd, 0 tot 1. */
  base?: number
  /** Bliksem, in seconden na het begin van de bui. */
  flashes?: number[]
}

/** Een bui die van tijd tot tijd over de wereld trekt, met minder licht en meer wind. */
export class Weather extends Group {
  readonly mood = { sun: 1, env: 1, gust: 1 }
  /** 0 = droog, 1 = midden in de bui. */
  amount = 0
  private fall = { value: 0 }
  private px = { value: 500 }

  constructor(readonly o: WeatherOpts) {
    super()
    if (o.kind === 'rain') this.add(this.rain(2600), this.splashes(420))
    else this.add(this.snow(6500))
  }

  update(t: number, viewHeight = 1000) {
    const { o, mood } = this
    const k = mod(t - o.at, o.every)
    const a = (this.amount = t < o.at - 1 ? 0 : smooth(0, 5, k) * (1 - smooth(o.lasts - 6, o.lasts, k)))
    this.fall.value = Math.max(o.base ?? 0, a)
    this.px.value = viewHeight / 2
    this.visible = this.fall.value > 0.01
    const rain = o.kind === 'rain'
    let flash = 0
    if (t >= o.at) for (const f of o.flashes ?? []) {
      const d = k - f
      if (d >= 0) flash += Math.exp(-d / 0.07) + 0.8 * (d > 0.16 ? Math.exp(-(d - 0.16) / 0.13) : 0)
    }
    mood.sun = 1 - a * (rain ? 0.72 : 0.6) + flash * 1.1
    mood.env = 1 - a * (rain ? 0.42 : 0.22) + flash * 0.9
    mood.gust = 1 + a * (rain ? 1.1 : 1.8)
  }

  private rain(n: number) {
    const { radius: R, top } = this.o
    const r = rng(77)
    const pos = new Float32Array(n * 12), corner = new Float32Array(n * 8), idx: number[] = []
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * R, x = Math.cos(a) * d, z = Math.sin(a) * d, s = r()
      for (let c = 0; c < 4; c++) {
        pos.set([x, s, z], (i * 4 + c) * 3)
        corner.set([c & 1 ? 1 : -1, c >> 1], (i * 4 + c) * 2)
      }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('corner', new BufferAttribute(corner, 2))
    g.setIndex(idx)
    const m = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { uTime: clock, uFall: this.fall, uGust: gust },
      vertexShader: `attribute vec2 corner; uniform float uTime, uFall, uGust; varying float vA;
        void main() {
          float id = fract(position.y * 91.7 + position.x * 7.3);
          float f = fract(position.y + uTime * (1.15 + id * 0.35));
          vec3 dir = normalize(vec3((uGust - 1.0) * 0.16, 1.0, (uGust - 1.0) * 0.06));
          vec3 p = vec3(position.x, 0.0, position.z) + dir * (${top.toFixed(2)} * (1.0 - f) + corner.y * 0.62);
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          vec3 side = normalize(cross(mat3(modelViewMatrix) * dir, v.xyz));
          v.xyz += side * corner.x * 0.011 * length(modelMatrix[0].xyz);
          vA = step(id, uFall) * (0.25 + 0.75 * corner.y) * smoothstep(0.0, 0.06, f) * smoothstep(1.5, 6.0, -v.z / length(modelMatrix[0].xyz)); // vlak voor de camera onzichtbaar
          gl_Position = vA > 0.0 ? projectionMatrix * v : vec4(2.0);
        }`,
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(vec3(0.62, 0.7, 0.78), vA * 0.42); }',
    }))
    m.frustumCulled = false
    m.renderOrder = 8
    return m
  }

  /** Kringetjes waar druppels neerkomen. */
  private splashes(n: number) {
    const { radius: R, height } = this.o
    const r = rng(78)
    const pos = new Float32Array(n * 12), corner = new Float32Array(n * 8), seed = new Float32Array(n * 4), idx: number[] = []
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * R * 0.97, x = Math.cos(a) * d, z = Math.sin(a) * d, s = r()
      for (let c = 0; c < 4; c++) {
        pos.set([x, height(x, z) + 0.035, z], (i * 4 + c) * 3)
        corner.set([c & 1 ? 1 : -1, c >> 1 ? 1 : -1], (i * 4 + c) * 2)
        seed[i * 4 + c] = s
      }
      idx.push(i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('corner', new BufferAttribute(corner, 2))
    g.setAttribute('seed', new BufferAttribute(seed, 1))
    g.setIndex(idx)
    const m = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uTime: clock, uFall: this.fall },
      vertexShader: `attribute vec2 corner; attribute float seed; uniform float uTime, uFall; varying vec2 vC; varying float vT;
        void main() { vC = corner; vT = fract(uTime * 2.1 + seed * 13.0);
          float on = step(fract(seed * 57.0), uFall);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(corner.x, 0.0, corner.y) * (0.03 + 0.13 * vT) * on, 1.0); }`,
      fragmentShader: `varying vec2 vC; varying float vT;
        void main() { float d = length(vC); gl_FragColor = vec4(vec3(0.6, 0.68, 0.74), smoothstep(0.55, 0.8, d) * (1.0 - smoothstep(0.8, 1.0, d)) * (1.0 - vT) * 0.55); }`,
    }))
    m.frustumCulled = false
    m.renderOrder = 8
    return m
  }

  private snow(n: number) {
    const { radius: R, top } = this.o
    const r = rng(79)
    const pos = new Float32Array(n * 3), seed = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * R
      pos.set([Math.cos(a) * d, r(), Math.sin(a) * d], i * 3)
      seed[i] = r()
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(pos, 3))
    g.setAttribute('seed', new BufferAttribute(seed, 1))
    const m = new Points(g, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { uTime: clock, uFall: this.fall, uGust: gust, uPx: this.px },
      vertexShader: `attribute float seed; uniform float uTime, uFall, uGust, uPx; varying float vA;
        void main() {
          float f = fract(position.y + uTime * (0.055 + seed * 0.045));
          vec3 p = vec3(position.x, ${top.toFixed(2)} * (1.0 - f), position.z);
          // Wind blaast de vlokken door de wereld; aan de rand komen ze aan de andere kant terug
          float push = (uGust - 1.0) * 1.4 * (0.7 + seed) + 0.25;
          p.x += sin(uTime * (0.8 + seed) + seed * 40.0) * 0.35 + (f - 0.5) * push * 5.0;
          p.z += cos(uTime * (0.6 + seed) + seed * 70.0) * 0.35 + (f - 0.5) * push * 1.6;
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          float edge = 1.0 - smoothstep(${(R * 0.9).toFixed(2)}, ${(R * 1.02).toFixed(2)}, length(p.xz));
          vA = step(fract(seed * 31.0), uFall) * edge * smoothstep(0.0, 0.08, f);
          gl_PointSize = clamp(uPx * (0.05 + seed * 0.055) * length(modelMatrix[0].xyz) * projectionMatrix[1][1] / -v.z, 1.0, 60.0);
          gl_Position = vA > 0.0 ? projectionMatrix * v : vec4(2.0);
        }`,
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.93, 0.96, 1.0), (1.0 - smoothstep(0.25, 1.0, d)) * vA * 0.95); }',
    }))
    m.frustumCulled = false
    m.renderOrder = 8
    return m
  }
}
