import { watch } from './lib/progress'

const el = document.getElementById('loader')!
const title = el.querySelector('b')!, line = el.querySelector('span')!, rings = [...el.querySelectorAll('path')]
let now: Loading | undefined

interface Loading {
  /** Alles is binnen; nu wordt er nog gerekend. */
  stage(text: string): void
  end(): void
}

const light = (part: number) => rings.forEach((r, i) => r.classList.toggle('on', part * rings.length > i + 0.5))

function leave() {
  if (!('leaving' in el.dataset)) return
  el.dataset.state = 'off'
  delete el.dataset.leaving
}

/**
 * Laat zien wat er geladen wordt en hoe ver het is. Een nieuwe melding vervangt de vorige.
 * Is het binnen `delay` ms klaar, dan verschijnt er niets.
 */
export function loading(name: string, what: string, files: (path: string) => boolean, after = '', delay = 180): Loading {
  now?.end()
  leave()
  const full = el.dataset.state === 'full'
  let text = what, part = 0, open = full
  const paint = () => {
    if (!open) return
    title.textContent = name
    line.textContent = part > 0 && part < 1 && text === what ? `${text}, ${Math.floor(part * 100)}%` : text
    light(part)
  }
  const show = () => {
    open = true
    el.dataset.state = full ? 'full' : 'card'
    paint()
  }
  const timer = full ? 0 : window.setTimeout(show, delay)
  const unwatch = watch(files, (p) => {
    part = p
    if (p >= 1 && after) text = after
    paint()
  })
  paint()
  const me: Loading = {
    stage(t) {
      text = t
      part = 1
      paint()
    },
    end() {
      if (now !== me) return
      now = undefined
      clearTimeout(timer)
      unwatch()
      if (!full) return void (el.dataset.state = 'off')
      // Het volle scherm vervaagt eerst en wordt dan pas een kaartje
      el.dataset.leaving = ''
      setTimeout(leave, 200)
    },
  }
  return (now = me)
}
