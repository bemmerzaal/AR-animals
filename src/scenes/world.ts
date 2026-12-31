import type { Color, Group, Vector3 } from 'three'

export interface Soundscape {
  /** Achtergrond die rondloopt, een bestand in public/sound. */
  bed: string
  volume: number
  /** Geluid op seconde `at` van de wereld, daarna elke `every` seconden. */
  cues: { name: string; at: number; every: number; volume: number }[]
}

/** Een wereld in echte meters. De kijker of de AR-modus bepaalt hoe groot hij getoond wordt. */
export interface World {
  group: Group
  radius: number
  /** Laagste punt, zodat de wereld precies op tafel staat. */
  bottom: number
  sun: { dir: Vector3; color: number; intensity: number }
  env: { name: string; intensity: number }
  /** Achtergrond buiten AR. */
  sky: { top: Color; horizon: Color; ground: Color }
  camera: { from: [number, number, number]; to: [number, number, number] }
  sound: Soundscape
  /** Weer van dit moment: keer zon en hemellicht, en windkracht. De wereld werkt dit zelf bij. */
  mood?: { sun: number; env: number; gust: number }
  update(time: number, dt: number): void
}

export interface SceneInfo {
  id: string
  title: string
  blurb: string
  load(): Promise<World>
  /** Lucht die apart binnenkomt. */
  hdr?: string
}
