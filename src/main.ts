import QRCode from 'qrcode'
import { ArSession, loadEngine, type ArStatus } from './ar'
import { Ambience } from './audio'
import { ANIMALS, SCENES, exists } from './scenes'
import { Viewer } from './viewer'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const body = document.body
const params = new URLSearchParams(location.search)
const sound = new Ambience()

const wantedId = params.get('scene')
let current = exists(wantedId) ? wantedId! : SCENES[0].id
let lastAnimal = ANIMALS.some((a) => a.id === current) ? current : ANIMALS[0].id
let ar: ArSession | undefined

const viewer = new Viewer($<HTMLCanvasElement>('view'))

// --- Keuzes ---
const chip = (id: string, title: string, on: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.dataset.id = id
  b.textContent = title
  b.addEventListener('click', on)
  return b
}
const scenes = $('scenes'), animals = $('animals')
SCENES.forEach((s) => scenes.append(chip(s.id, s.title, () => void choose(s.id))))
scenes.append(chip('dieren', 'Losse dieren', () => void choose(lastAnimal)))
ANIMALS.forEach((a) => animals.append(chip(a.id, a.title, () => void choose(a.id))))

function mark() {
  const animal = ANIMALS.find((a) => a.id === current)
  const scene = SCENES.find((s) => s.id === current)
  for (const b of scenes.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === (animal ? 'dieren' : current)))
  for (const b of animals.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === current))
  animals.hidden = !animal
  // Op een telefoon scrollen de keuzes opzij; laat zien wat er gekozen is
  for (const row of [scenes, animals]) {
    const on = row.querySelector<HTMLElement>('[aria-pressed=true]')
    if (on) row.scrollTo({ left: on.offsetLeft - row.offsetLeft - 48 })
  }
  $('blurb').textContent = scene?.blurb ?? (animal ? `${animal.title}. ${animal.fact}. In AR kun je het dier op ware grootte naast je zetten.` : '')
}

async function choose(id: string) {
  current = id
  if (ANIMALS.some((a) => a.id === id)) lastAnimal = id
  mark()
  const busy = [...scenes.children].find((b) => b.getAttribute('aria-pressed') === 'true')
  busy?.setAttribute('aria-busy', 'true')
  try {
    if (ar) await ar.show(id)
    else await viewer.stage.show(id)
    if (current !== id) return
    const w = (ar?.stage ?? viewer.stage).current
    sound.play(w?.sound ?? 'none')
    body.dataset.tone = id === 'rif' ? 'dark' : 'light'
  } catch (e) {
    console.error(e)
    say('Deze wereld kon niet laden. Controleer je verbinding en kies hem opnieuw.')
  } finally {
    busy?.removeAttribute('aria-busy')
  }
}

// --- Meldingen ---
let hideAt = 0
function say(text: string, ms = 0) {
  const h = $('hint')
  h.textContent = text
  h.hidden = !text
  clearTimeout(hideAt)
  if (ms) hideAt = window.setTimeout(() => (h.hidden = true), ms)
}

function status(s: ArStatus, detail?: string) {
  if (s === 'camera') say('Geef toegang tot je camera.')
  if (s === 'zoeken') say('Richt op de poster. Geen poster? Tik op de vloer.')
  if (s === 'geplaatst') say('Sleep, draai of knijp om de wereld te verplaatsen.', 4500)
  if (s === 'fout') {
    say(detail ?? 'AR werkt hier niet.')
  }
}

// --- AR ---
const mobile = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform))
const testAr = params.has('artest')
if (!mobile && !testAr) {
  document.querySelector<HTMLElement>('.go')!.hidden = true
  $('handoff').hidden = false
  const link = new URL(location.href)
  link.hash = ''
  void QRCode.toCanvas($<HTMLCanvasElement>('qr'), link.href, { width: 264, margin: 2, color: { dark: '#1c2a22', light: '#ffffff' } })
}

async function startAr() {
  const canvas = document.createElement('canvas')
  canvas.id = 'ar'
  canvas.setAttribute('aria-label', 'Camerabeeld met de gekozen wereld')
  $('view').after(canvas)
  viewer.stop()
  body.dataset.mode = 'ar'
  $('life').setAttribute('aria-pressed', 'false')
  say('AR wordt geladen.')
  ar = new ArSession(canvas, current, status)
  if (testAr) (window as unknown as { ar: ArSession }).ar = ar
  try {
    await ar.start(testAr)
  } catch (e) {
    stopAr()
    say(e instanceof Error ? e.message : 'AR kon niet starten.', 7000)
  }
}

function stopAr() {
  ar?.stop()
  ar = undefined
  $('ar')?.remove()
  body.dataset.mode = 'home'
  say('')
  viewer.start()
  void choose(current)
}

$('start').addEventListener('click', () => void startAr())
$('close').addEventListener('click', stopAr)
$('again').addEventListener('click', () => {
  ar?.reset()
  $('life').setAttribute('aria-pressed', 'false')
})
$('life').addEventListener('click', (e) => {
  if (!ar) return
  const on = !ar.lifeSize
  ar.setLifeSize(on)
  ;(e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on))
  say(on ? 'Ware grootte. Doe een stap achteruit en kijk om je heen.' : 'Terug op tafelformaat.', 3500)
})
$('sound').addEventListener('click', (e) => {
  sound.toggle()
  ;(e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(sound.on))
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) viewer.stop()
  else if (!ar) viewer.start()
})

viewer.start()
void choose(current).then(() => {
  // Alvast klaarzetten, zodat AR na de tik meteen start
  if (mobile) setTimeout(() => void loadEngine().catch(() => {}), 1500)
})
if (params.has('debug')) (window as unknown as { viewer: Viewer }).viewer = viewer
