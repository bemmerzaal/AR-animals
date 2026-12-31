import {
  ACESFilmicToneMapping, CircleGeometry, DirectionalLight, Group, Mesh, PCFShadowMap, PMREMGenerator, ShadowMaterial,
  SRGBColorSpace, type Camera, type Scene, type Texture, type WebGLRenderer,
} from 'three'
import { hdr } from './lib/assets'
import { pictures } from './lib/progress'
import { clock, gust, water } from './lib/nature'
import { world } from './scenes'
import type { World } from './scenes/world'

/** Draait een wereld af, in de kijker en in AR met dezelfde code. */
export class Stage {
  readonly anchor = new Group()
  current?: World
  time = 0
  /** Alles staat stil: dieren, water, wind en weer. Plaats en grootte blijven gewoon werken. */
  paused = false
  private wanted = ''
  private sun = new DirectionalLight()
  private catcher = new Mesh(new CircleGeometry(1, 48).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.34 }))
  private pmrem: PMREMGenerator
  private envs = new Map<string, Texture>()
  private grow = 1
  private warm = new WeakSet<World>()
  private size = 1

  constructor(readonly renderer: WebGLRenderer, readonly scene: Scene, private camera: Camera, private onSwap: (w: World) => void = () => {}) {
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 0.95
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = PCFShadowMap
    this.pmrem = new PMREMGenerator(renderer)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.radius = 2.5
    this.catcher.receiveShadow = true
    this.catcher.renderOrder = -2
    this.anchor.add(this.sun, this.sun.target, this.catcher)
    scene.add(this.anchor)
  }

  async show(id: string) {
    this.wanted = id
    const w = await world(id)
    let env = this.envs.get(w.env.name)
    if (!env) {
      env = this.pmrem.fromEquirectangular(await hdr(w.env.name)).texture
      this.envs.set(w.env.name, env)
    }
    // Pas tonen als de plaatjes er zijn en de grafische kaart klaar is: anders zie je zwarte vlakken en hapert het begin
    await pictures()
    if (this.wanted !== id) return
    if (!this.warm.has(w)) {
      this.scene.environment ??= env
      await Promise.race([this.renderer.compileAsync(w.group, this.camera, this.scene), new Promise((ok) => setTimeout(ok, 5000))]).catch(() => {})
      this.warm.add(w)
    }
    if (this.wanted !== id) return
    if (this.current && this.current !== w) this.anchor.remove(this.current.group)
    this.current = w
    this.anchor.add(w.group)
    this.scene.environment = env
    this.scene.environmentIntensity = w.env.intensity
    this.sun.color.set(w.sun.color)
    this.sun.intensity = w.sun.intensity
    this.sun.position.copy(w.sun.dir).normalize().multiplyScalar(w.radius * 2.6)
    this.catcher.position.y = w.bottom
    this.catcher.scale.setScalar(w.radius * 2.4)
    this.time = 0
    // Eerst even inlopen, zodat scholen en poten op hun plek staan
    for (let i = 0; i < 40; i++) w.update(-2 + i / 20, 0.05)
    this.grow = 0
    this.setSize(this.size)
    this.onSwap(w)
  }

  /** Schaal ten opzichte van echte meters. */
  setSize(s: number) {
    this.size = s
    const w = this.current
    if (!w) return
    const r = w.radius * s * 1.12
    const c = this.sun.shadow.camera
    c.left = c.bottom = -r
    c.right = c.top = r
    c.near = r * 0.2
    c.far = w.radius * s * 5
    c.updateProjectionMatrix()
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.03 * s * (w.radius / 12)
  }

  update(dt: number) {
    const w = this.current
    if (!w) return
    dt = Math.min(dt, 0.05)
    this.grow = Math.min(1, this.grow + dt * 2.6)
    const e = 1 - (1 - this.grow) ** 3
    const s = this.size * (0.86 + 0.14 * e)
    this.anchor.scale.setScalar(s)
    water.scale.value = s
    if (this.paused) return
    this.time += dt
    clock.value += dt
    w.group.userData.viewHeight = this.renderer.domElement.height
    w.update(this.time, dt)
    this.sun.intensity = w.sun.intensity * (w.mood?.sun ?? 1)
    this.scene.environmentIntensity = w.env.intensity * (w.mood?.env ?? 1)
    gust.value = w.mood?.gust ?? 1
  }

  dispose() {
    this.envs.forEach((t) => t.dispose())
    this.pmrem.dispose()
    if (this.current) this.anchor.remove(this.current.group)
    this.scene.remove(this.anchor)
  }
}
