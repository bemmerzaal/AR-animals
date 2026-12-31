import { BackSide, Color, Mesh, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Stage } from './stage'
import type { World } from './scenes/world'

/** Gewone 3D-weergave, voor het startscherm en voor apparaten zonder AR. */
export class Viewer {
  readonly renderer: WebGLRenderer
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(35, 1, 0.1, 400)
  readonly controls: OrbitControls
  readonly stage: Stage
  private sky: ShaderMaterial
  private last = 0
  private running = false
  private touched = false
  private bare = false
  private observer: ResizeObserver

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.maxPolarAngle = Math.PI * 0.54
    this.controls.enablePan = false
    this.controls.autoRotateSpeed = 0.35
    this.controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches
    this.controls.addEventListener('start', () => {
      this.touched = true
      this.controls.autoRotate = false
    })
    this.sky = new ShaderMaterial({
      side: BackSide, depthWrite: false,
      uniforms: { top: { value: new Color(0xcfd3c2) }, horizon: { value: new Color(0xe9e5d3) }, ground: { value: new Color(0xb9b69f) }, light: { value: 1 } },
      vertexShader: 'varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, horizon, ground; uniform float light;
        void main() { float h = normalize(d).y; vec3 c = mix(horizon, top, smoothstep(0.0, 0.55, h)); c = mix(c, ground, smoothstep(0.02, -0.5, h));
          gl_FragColor = vec4(c * light, 1.0); #include <colorspace_fragment>
        }`.replace('; #include', ';\n#include'),
    })
    const dome = new Mesh(new SphereGeometry(200, 32, 24), this.sky)
    dome.renderOrder = -10
    this.scene.add(dome)
    this.stage = new Stage(this.renderer, this.scene, this.camera, (w) => this.frame(w))
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()
  }

  private frame(w: World) {
    this.sky.uniforms.top.value = w.sky.top
    this.sky.uniforms.horizon.value = w.sky.horizon
    this.sky.uniforms.ground.value = w.sky.ground
    this.controls.target.set(...w.camera.to)
    const from = new Vector3(...w.camera.from).sub(this.controls.target)
    // Staand scherm: verder weg, zodat de hele wereld past
    from.multiplyScalar(this.camera.aspect < 1 ? 1 + (1 / this.camera.aspect - 1) * 0.62 : 1)
    this.camera.position.copy(this.controls.target).add(from)
    this.controls.minDistance = w.radius * 0.35
    this.controls.maxDistance = w.radius * 6
    if (!this.touched) this.controls.update()
  }

  /** Zonder paneel staat het beeld in het midden. */
  setBare(on: boolean) {
    this.bare = on
    this.resize()
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    // Onderin staat het paneel: schuif het beeld iets omhoog
    const wide = w >= 800
    if (this.bare) this.camera.clearViewOffset()
    else this.camera.setViewOffset(w, h, wide ? -Math.min(236, w * 0.2) : 0, wide ? 0 : h * 0.13, w, h)
    this.camera.updateProjectionMatrix()
  }

  start() {
    if (this.running) return
    this.running = true
    this.last = performance.now()
    const tick = (now: number) => {
      if (!this.running) return
      requestAnimationFrame(tick)
      this.step((now - this.last) / 1000)
      this.last = now
    }
    requestAnimationFrame(tick)
  }

  step(dt: number) {
    this.stage.update(dt)
    this.sky.uniforms.light.value = this.stage.current?.mood?.env ?? 1
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  stop() {
    this.running = false
  }
}
