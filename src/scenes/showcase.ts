import { CircleGeometry, Color, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { Track, loop, type Sample } from '../lib/math'
import { LAND, SEA, swimmer, walker, type LandName, type SeaName } from '../lib/species'
import type { Soundscape, World } from './world'

export const ANIMALS: { id: LandName | SeaName; title: string; fact: string }[] = [
  { id: 'lion', title: 'Leeuw', fact: 'Schouderhoogte 1,15 m' },
  { id: 'lioness', title: 'Leeuwin', fact: 'Schouderhoogte 1 m' },
  { id: 'elephant', title: 'Olifant', fact: 'Schouderhoogte 2,9 m' },
  { id: 'giraffe', title: 'Giraffe', fact: 'Schouderhoogte 2,9 m' },
  { id: 'zebra', title: 'Zebra', fact: 'Schouderhoogte 1,35 m' },
  { id: 'gazelle', title: 'Gazelle', fact: 'Schouderhoogte 70 cm' },
  { id: 'polarbear', title: 'IJsbeer', fact: 'Schouderhoogte 1,45 m' },
  { id: 'tiger', title: 'Tijger', fact: 'Schouderhoogte 1,05 m' },
  { id: 'gorilla', title: 'Gorilla', fact: 'Rughoogte 1,3 m' },
  { id: 'macaw', title: 'Ara', fact: 'Lengte 1 m' },
  { id: 'wolf', title: 'Wolf', fact: 'Schouderhoogte 85 cm' },
  { id: 'reindeer', title: 'Rendier', fact: 'Schouderhoogte 1,15 m' },
  { id: 'fox', title: 'Vos', fact: 'Schouderhoogte 45 cm' },
  { id: 'shark', title: 'Witte haai', fact: 'Lengte 4,2 m' },
  { id: 'orca', title: 'Orka', fact: 'Lengte 5,2 m' },
  { id: 'dolphin', title: 'Dolfijn', fact: 'Lengte 2,4 m' },
  { id: 'manta', title: 'Manta', fact: 'Lengte 2,2 m' },
  { id: 'turtle', title: 'Zeeschildpad', fact: 'Lengte 1,25 m' },
  { id: 'seal', title: 'Zeehond', fact: 'Lengte 1,6 m' },
]

const voice = (bed: string, name: string, every: number, volume = 0.8): Soundscape =>
  ({ bed, volume: bed === 'reef' ? 0.7 : 0.45, cues: [{ name, at: 1.2, every, volume }] })
const VOICE: Record<LandName | SeaName, Soundscape> = {
  lion: voice('savanna', 'lion', 18), lioness: voice('savanna', 'lioness', 13), elephant: voice('savanna', 'elephant', 16),
  giraffe: voice('savanna', 'giraffe', 11), zebra: voice('savanna', 'zebra', 13), gazelle: voice('savanna', 'gazelle', 10),
  polarbear: voice('polar', 'bear', 14), seal: voice('polar', 'seal', 11), orca: voice('reef', 'orca', 15, 0.5),
  tiger: voice('jungle', 'tiger', 14), gorilla: voice('jungle', 'gorilla', 15), macaw: voice('jungle', 'macaw', 11),
  wolf: voice('winter', 'wolf', 18), reindeer: voice('winter', 'reindeer', 12), fox: voice('winter', 'fox', 11),
  shark: voice('reef', 'shark', 15), dolphin: voice('reef', 'dolphin', 12), manta: voice('reef', 'swim', 12), turtle: voice('reef', 'swim', 12),
  tang: voice('reef', 'swim', 12), clownfish: voice('reef', 'swim', 12),
}

const sample: Sample = { pos: new Vector3(), yaw: 0, pitch: 0, speed: 0, turn: 0, dist: 0 }

/** Eén dier, los van een wereld. Landdieren stappen rond, zeedieren zwemmen op ooghoogte door de kamer. */
export async function showcase(id: LandName | SeaName): Promise<World> {
  const group = new Group()
  const land = id in LAND
  const size = land ? LAND[id as LandName].height * 1.5 : SEA[id as SeaName].length
  const R = Math.max(0.9, size * (land ? 1.15 : 1.05))
  const disc = new Mesh(new CircleGeometry(R * 1.12, 96).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.05, depthWrite: false }))
  disc.position.y = 0.001
  group.add(disc)

  let update: World['update']
  if (land) {
    const w = await walker(id as LandName)
    group.add(w)
    const h = LAND[id as LandName].height, v = 0.55 + h * 0.18
    const rr = R * 0.62, period = (2 * Math.PI * rr) / v + 9
    const n = 10
    const walk = period - 9
    const track = new Track([
      ...Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / (n + 1)) * Math.PI * 2
        return { t: (i / (n + 1)) * walk, p: [Math.sin(a) * rr, Math.cos(a) * rr] as [number, number] }
      }),
      { t: walk, p: [0, rr] }, { t: walk + 7.6, p: [0, rr] },
    ], period, { turnSmooth: 0.4, pivot: 40 })
    update = (t) => {
      const s = track.at(t, sample)
      w.position.set(s.pos.x, 0, s.pos.z)
      w.rotation.y = s.yaw
      const idle = s.speed < 0.08
      w.pose({ speed: s.speed, dist: s.dist, turn: s.turn, headUp: idle ? 0.5 : 0 }, t)
    }
  } else if (id === 'seal') {
    const s = await swimmer('seal')
    s.position.y = 0.02
    group.add(s)
    update = (t, dt) => s.stroke(dt, 0.3, 0.05, Math.sin(t * 0.6) * 0.5)
  } else {
    const s = await swimmer(id as SeaName)
    group.add(s)
    const L = SEA[id as SeaName].length, y = Math.max(0.9, L * 0.45), q = R * 0.66
    const path = loop([[q, y, 0], [0, y * 1.12, q], [-q, y, 0], [0, y * 0.9, -q]], id === 'macaw' ? 5 : 7 + L * 1.6)
    const beat = id === 'turtle' ? 0.4 : id === 'manta' ? 0.32 : id === 'macaw' ? 2.6 : 0.75
    update = (t, dt) => {
      const p = path.at(t, sample)
      s.position.copy(p.pos)
      s.rotation.set(-p.pitch, p.yaw, -p.turn * 0.35)
      s.stroke(dt, beat, undefined, Math.min(1, Math.max(-1, p.turn)))
    }
  }

  const c = R * 2.5
  return {
    group, radius: R, bottom: 0,
    sun: { dir: new Vector3(-0.5, 0.9, 0.55), color: 0xfff2df, intensity: 2.6 },
    env: { name: 'studio', intensity: 0.75 },
    sky: { top: new Color(0xc9cdbb), horizon: new Color(0xe9e5d3), ground: new Color(0xb9b69f) },
    camera: { from: [c * 0.9, R * 0.95 + 0.3, c * 1.15], to: [0, size * (land ? 0.42 : 0.4), 0] },
    sound: VOICE[id],
    update,
  }
}
