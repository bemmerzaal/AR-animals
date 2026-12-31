import {
  DataTexture, EquirectangularReflectionMapping, FloatType, LoadingManager, NearestFilter, NoColorSpace, RGBAFormat,
  RepeatWrapping, SRGBColorSpace,
  Texture, TextureLoader,
} from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { track } from './progress'

export const manager = new LoadingManager()
const textures = new TextureLoader(manager)
const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
const base = import.meta.env.BASE_URL

const texCache = new Map<string, Texture>()
export function tex(name: string, repeat = 1, color = true): Texture {
  const key = `${name}|${repeat}`
  let t = texCache.get(key)
  if (!t) {
    const path = `tex/${name}.webp`
    let made!: Texture
    void track(path, () => new Promise<void>((ok) => (made = textures.load(`${base}${path}`, () => ok(), undefined, () => ok()))))
    t = made
    t.wrapS = t.wrapT = RepeatWrapping
    t.repeat.set(repeat, repeat)
    t.anisotropy = 4
    t.colorSpace = color ? SRGBColorSpace : NoColorSpace
    texCache.set(key, t)
  }
  return t
}

const modelCache = new Map<string, Promise<GLTF>>()
export function model(name: string) {
  let p = modelCache.get(name)
  if (!p) {
    const path = `animals/${name}.glb`
    p = track(path, (seen) => gltf.loadAsync(`${base}${path}`, (e) => seen(e.loaded)))
    modelCache.set(name, p)
    p.catch(() => modelCache.delete(name))
  }
  return p
}

const hdrs: Record<string, () => Promise<{ default: string }>> = {
  sunset: () => import('@pmndrs/assets/hdri/sunset.exr.js'),
  dawn: () => import('@pmndrs/assets/hdri/dawn.exr.js'),
}
/**
 * Eigen verloop van zenit naar bodem. In AR kijk je van bovenaf, en dan branden de
 * bovenkanten uit onder een echte buitenlucht-HDR.
 */
const GRADIENTS: Record<string, [number, number, number][]> = {
  studio: [[1.15, 1.17, 1.2], [0.95, 0.94, 0.9], [0.5, 0.47, 0.42]],
  onderwater: [[0.62, 0.95, 1.05], [0.2, 0.5, 0.62], [0.22, 0.34, 0.36]],
}
function gradient(stops: [number, number, number][]) {
  const W = 64, H = 32, d = new Float32Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    const k = (y / (H - 1)) * 2, i = Math.min(1, Math.floor(k)), f = k - i
    // Rij 0 van een DataTexture is de onderkant
    const a = stops[2 - i], b = stops[1 - i]
    for (let x = 0; x < W; x++) for (let c = 0; c < 4; c++) d[(y * W + x) * 4 + c] = c === 3 ? 1 : a[c] + (b[c] - a[c]) * f
  }
  const t = new DataTexture(d, W, H, RGBAFormat, FloatType)
  t.mapping = EquirectangularReflectionMapping
  t.minFilter = t.magFilter = NearestFilter
  t.needsUpdate = true
  return t
}

const hdrCache = new Map<string, Promise<Texture>>()
export function hdr(name: keyof typeof hdrs | string) {
  let p = hdrCache.get(name)
  if (!p && GRADIENTS[name]) hdrCache.set(name, (p = Promise.resolve(gradient(GRADIENTS[name]))))
  if (!p) {
    p = track(`hdr/${name}`, () => hdrs[name]()).then(async (m) => {
      const t = await new EXRLoader().loadAsync(m.default)
      t.mapping = EquirectangularReflectionMapping
      return t
    })
    hdrCache.set(name, p)
  }
  return p
}
