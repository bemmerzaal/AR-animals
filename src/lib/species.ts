import type { MeshStandardMaterial } from 'three'
import { Swimmer, type SwimOpts } from './swimmer'
import { Walker, type Gait } from './walker'

export type LandName = 'lioness' | 'lion' | 'zebra' | 'elephant' | 'giraffe' | 'gazelle' | 'polarbear' | 'tiger' | 'wolf' | 'reindeer' | 'gorilla' | 'fox'
export type SeaName = 'shark' | 'turtle' | 'dolphin' | 'manta' | 'clownfish' | 'tang' | 'orca' | 'seal' | 'macaw'

const cat = { walk: 1.25, run: 3.0, shift: 2.6, neckDrop: 0.75, headDrop: 0.35, flex: 1.5, lift: 0.1 }

export const LAND: Record<LandName, Gait> = {
  lioness: { ...cat, height: 1.0 },
  lion: { ...cat, height: 1.15 },
  zebra: { height: 1.35, walk: 1.15, run: 3.0, shift: 2.6, neckDrop: 1.35, headDrop: 0.25, flex: 0.6, lift: 0.1 },
  elephant: { height: 2.9, walk: 0.8, run: 1.3, shift: 6, neckDrop: 0.12, headDrop: 0.1, flex: 0, lift: 0.05 },
  giraffe: { height: 2.9, walk: 0.95, run: 1.8, shift: 4, neckDrop: 0.5, headDrop: 0.2, flex: 0.3, lift: 0.07 },
  gazelle: { height: 0.7, walk: 1.15, run: 3.8, shift: 1.9, neckDrop: 1.35, headDrop: 0.3, flex: 1.0, lift: 0.12 },
  polarbear: { height: 1.45, walk: 1.0, run: 2.2, shift: 3, neckDrop: 0.55, headDrop: 0.25, flex: 0.8, lift: 0.09 },
  tiger: { ...cat, walk: 1.08, height: 1.05 },
  wolf: { height: 0.85, walk: 1.2, run: 3.2, shift: 2.4, neckDrop: 1.0, headDrop: 0.35, flex: 1.2, lift: 0.1 },
  reindeer: { height: 1.15, walk: 1.15, run: 2.8, shift: 2.5, neckDrop: 1.25, headDrop: 0.3, flex: 0.6, lift: 0.1 },
  fox: { height: 0.45, walk: 1.3, run: 3.4, shift: 1.7, neckDrop: 1.1, headDrop: 0.35, flex: 1.3, lift: 0.12 },
  gorilla: { height: 1.3, walk: 0.75, run: 1.5, shift: 3, neckDrop: 0.5, headDrop: 0.25, flex: 0.4, lift: 0.06 },
}

export const SEA: Record<SeaName, SwimOpts> = {
  shark: { length: 4.2, stroke: 'side', amp: 0.09 },
  turtle: { length: 1.25, stroke: 'turtle', amp: 0.55, body: 0.2 },
  dolphin: { length: 2.4, stroke: 'dorsal', amp: 0.1 },
  manta: { length: 2.2, stroke: 'ray', amp: 0.3 },
  clownfish: { length: 0.3, stroke: 'side', amp: 0.14 },
  tang: { length: 0.42, stroke: 'side', amp: 0.1 },
  orca: { length: 5.2, stroke: 'dorsal', amp: 0.09 },
  seal: { length: 1.6, stroke: 'rest', amp: 0.03 },
  macaw: { length: 1.05, stroke: 'bird', amp: 0.62 },
}

export type Finish = (m: MeshStandardMaterial) => void
export const walker = (n: LandName, finish?: Finish) => Walker.load(n, LAND[n], finish)
export const swimmer = (n: SeaName, finish?: Finish, over: Partial<SwimOpts> = {}) =>
  Swimmer.load(n, { ...SEA[n], ...over, finish })
