import { jungle } from './jungle'
import { polar } from './polar'
import { reef } from './reef'
import { savanna } from './savanna'
import { ANIMALS, showcase } from './showcase'
import { winter } from './winter'
import type { SceneInfo, World } from './world'

export const SCENES: SceneInfo[] = [
  { id: 'savanne', title: 'Savanne', blurb: 'Twee leeuwinnen besluipen een groep zebra’s. Na dertien seconden breekt de jacht los.', load: savanna },
  { id: 'rif', title: 'Koraalrif', blurb: 'Een witte haai duikt dwars door een school vis, terwijl de schildpad rustig doorzwemt.', load: reef },
  { id: 'jungle', title: 'Jungle', blurb: 'Een waterval in het regenwoud. Af en toe trekt er een onweersbui over.', load: jungle },
  { id: 'winterbos', title: 'Winterbos', blurb: 'Een bevroren meer tussen de sparren. Af en toe steekt er een sneeuwstorm op.', load: winter },
  { id: 'poolzee', title: 'Poolzee', blurb: 'Orka’s maken samen een golf om een zeehond van haar schots te spoelen.', load: polar },
]
export { ANIMALS }

const cache = new Map<string, Promise<World>>()
export function world(id: string): Promise<World> {
  let w = cache.get(id)
  if (!w) {
    const s = SCENES.find((q) => q.id === id)
    const a = ANIMALS.find((q) => q.id === id)
    w = s ? s.load() : showcase((a ?? ANIMALS[0]).id)
    cache.set(id, w)
    w.catch(() => cache.delete(id))
  }
  return w
}
export const exists = (id: string | null) => !!id && (SCENES.some((s) => s.id === id) || ANIMALS.some((a) => a.id === id))
