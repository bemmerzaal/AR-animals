import {
  EquirectangularReflectionMapping, LoadingManager, NoColorSpace, RepeatWrapping, SRGBColorSpace,
  Texture, TextureLoader,
} from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

export const manager = new LoadingManager()
const textures = new TextureLoader(manager)
const gltf = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder)
const base = import.meta.env.BASE_URL

const texCache = new Map<string, Texture>()
export function tex(name: string, repeat = 1, color = true): Texture {
  const key = `${name}|${repeat}`
  let t = texCache.get(key)
  if (!t) {
    t = textures.load(`${base}tex/${name}.webp`)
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
    p = gltf.loadAsync(`${base}animals/${name}.glb`)
    modelCache.set(name, p)
    p.catch(() => modelCache.delete(name))
  }
  return p
}

const hdrs: Record<string, () => Promise<{ default: string }>> = {
  sunset: () => import('@pmndrs/assets/hdri/sunset.exr.js'),
  park: () => import('@pmndrs/assets/hdri/park.exr.js'),
  dawn: () => import('@pmndrs/assets/hdri/dawn.exr.js'),
  sky: () => import('@pmndrs/assets/hdri/sky.exr.js'),
}
const hdrCache = new Map<string, Promise<Texture>>()
export function hdr(name: keyof typeof hdrs | string) {
  let p = hdrCache.get(name)
  if (!p) {
    p = hdrs[name]().then(async (m) => {
      const t = await new EXRLoader().loadAsync(m.default)
      t.mapping = EquirectangularReflectionMapping
      return t
    })
    hdrCache.set(name, p)
  }
  return p
}
