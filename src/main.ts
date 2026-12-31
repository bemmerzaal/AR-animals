import QRCode from 'qrcode'
import { ArSession, loadEngine, SIZE, type ArStatus } from './ar'
import { Ambience } from './audio'
import { loading } from './loading'
import { ANIMALS, SCENES, exists } from './scenes'
import { Viewer } from './viewer'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const body = document.body
const params = new URLSearchParams(location.search)

const wantedId = params.get('scene')
let current = exists(wantedId) ? wantedId! : SCENES[0].id
let lastAnimal = ANIMALS.some((a) => a.id === current) ? current : ANIMALS[0].id
let ar: ArSession | undefined

const viewer = new Viewer($<HTMLCanvasElement>('view'))
const sound = new Ambience(() => (ar?.stage ?? viewer.stage).time)
let soundChosen = false
function setSound(on: boolean) {
  sound.toggle(on)
  $('sound').setAttribute('aria-pressed', String(on))
}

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

const nameOf = (id: string) => (SCENES.find((s) => s.id === id) ?? ANIMALS.find((a) => a.id === id))?.title ?? ''
const isEngine = (path: string) => path.startsWith('xr/')
const build = (id: string) => loading(nameOf(id), SCENES.some((s) => s.id === id) ? 'Dieren en landschap ophalen' : 'Dier ophalen', (p) => !isEngine(p), 'Alles op zijn plek zetten')

async function choose(id: string) {
  current = id
  if (ANIMALS.some((a) => a.id === id)) lastAnimal = id
  mark()
  const busy = [...scenes.children].find((b) => b.getAttribute('aria-pressed') === 'true')
  busy?.setAttribute('aria-busy', 'true')
  const wait = build(id)
  setPaused(false)
  try {
    // Een hele wereld op ware grootte is 30 meter breed; levensgroot is voor losse dieren
    if (ar?.lifeSize && !ANIMALS.some((a) => a.id === id)) {
      ar.setLifeSize(false)
      $('life').setAttribute('aria-pressed', 'false')
    }
    if (ar) await ar.show(id)
    else await viewer.stage.show(id)
    if (current !== id) return
    const w = (ar?.stage ?? viewer.stage).current
    if (w) sound.play(w.sound)
    body.dataset.tone = id === 'rif' ? 'dark' : 'light'
  } catch (e) {
    console.error(e)
    say('Deze wereld kon niet laden. Controleer je verbinding en kies hem opnieuw.')
  } finally {
    busy?.removeAttribute('aria-busy')
    wait.end()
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

// --- Pauze ---
/** Alleen het verhaal staat stil. De AR-motor volgt je gewoon, zodat je om de dieren heen kunt lopen. */
function setPaused(on: boolean) {
  if (ar?.stage) ar.stage.paused = on
  sound.pause(on)
  const b = $('pause')
  if (on) b.dataset.paused = ''
  else delete b.dataset.paused
  b.querySelector('span')!.textContent = on ? 'Speel af' : 'Pauzeer'
}

let arWait: ReturnType<typeof loading> | undefined
function status(s: ArStatus, detail?: string) {
  if (s === 'bouwen') arWait = build(current)
  if (s === 'gebouwd' || s === 'fout') arWait?.end()
  if (s === 'camera') say('Geef toegang tot je camera.')
  if (s === 'zoeken') say('Richt op de poster. Geen poster? Tik op de vloer.')
  if (s !== 'bouwen' && s !== 'gebouwd') {
    $('sizer').hidden = $('pause').hidden = s !== 'geplaatst'
    if (s !== 'geplaatst') setPaused(false)
  }
  if (s === 'geplaatst') say('Sleep om te verplaatsen, draai met twee vingers. De grootte stel je onderin in.', 5500)
  if (s === 'fout') {
    setClean(false)
    say(detail ?? 'AR werkt hier niet.')
  }
}

// --- Alleen beeld ---
let cleanTip = 0
function setClean(on: boolean) {
  if (on === 'clean' in body.dataset) return
  clearTimeout(cleanTip)
  viewer.setBare(on)
  if (on) {
    body.dataset.clean = 'tip'
    cleanTip = window.setTimeout(() => (body.dataset.clean = ''), 2600)
    // Op Android en computers verdwijnt ook de adresbalk; Safari op iPhone kan dit niet
    void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
  } else {
    delete body.dataset.clean
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  }
}
$('clean').addEventListener('click', () => setClean(true))
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) setClean(false)
})
document.addEventListener('keydown', () => setClean(false))
// Eén korte tik haalt de knoppen terug; slepen en knijpen blijven gewoon werken
let tap: { id: number; x: number; y: number; t: number } | undefined
document.addEventListener('pointerdown', (e) => {
  tap = e.isPrimary && 'clean' in body.dataset ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp } : undefined
}, true)
document.addEventListener('pointerup', (e) => {
  if (tap?.id === e.pointerId && e.timeStamp - tap.t < 400 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) setClean(false)
}, true)

// --- Grootte ---
// De schuif loopt in verhoudingen: naar links even ver kleiner als naar rechts groter, met 100% in het midden
const slider = $<HTMLInputElement>('size')
const span = Math.log(SIZE.max)
function showSize(scale: number) {
  const text = `${Math.round(scale * 100)}%`
  if (document.activeElement !== slider || Math.abs(toScale(+slider.value) - scale) > 0.02 * scale) slider.value = String(Math.round((Math.log(scale) / span) * 100))
  slider.setAttribute('aria-valuetext', text)
  $('percent').textContent = text
}
const toScale = (v: number) => (Math.abs(v) < 4 ? 1 : Math.exp((v / 100) * span))
slider.addEventListener('input', () => ar?.setScale(toScale(+slider.value)))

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
  // Deze tik is het moment waarop iOS geluid toestaat
  if (!soundChosen) setSound(true)
  const canvas = document.createElement('canvas')
  canvas.id = 'ar'
  canvas.setAttribute('aria-label', 'Camerabeeld met de gekozen wereld')
  $('view').after(canvas)
  viewer.stop()
  body.dataset.mode = 'ar'
  $('life').setAttribute('aria-pressed', 'false')
  say('')
  const wait = loading('AR starten', 'AR-motor ophalen', isEngine, 'Camera klaarzetten')
  ar = new ArSession(canvas, current, status, showSize)
  if (testAr) (window as unknown as { ar: ArSession }).ar = ar
  try {
    await ar.start(testAr)
    wait.end()
  } catch (e) {
    wait.end()
    stopAr()
    say(e instanceof Error ? e.message : 'AR kon niet starten.', 7000)
  }
}

function stopAr() {
  arWait?.end()
  setPaused(false)
  ar?.stop()
  ar = undefined
  $('ar')?.remove()
  body.dataset.mode = 'home'
  setClean(false)
  $('sizer').hidden = $('pause').hidden = true
  showSize(1)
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
$('pause').addEventListener('click', () => {
  const on = !ar?.stage?.paused
  setPaused(on)
  say(on ? 'Alles staat stil. Loop er gerust omheen.' : '', 3000)
})
$('life').addEventListener('click', (e) => {
  if (!ar) return
  const on = !ar.lifeSize
  ar.setLifeSize(on)
  ;(e.currentTarget as HTMLElement).setAttribute('aria-pressed', String(on))
  say(on ? 'Ware grootte. Doe een stap achteruit en kijk om je heen.' : 'Terug op tafelformaat.', 3500)
})
$('sound').addEventListener('click', () => {
  soundChosen = true
  setSound(!sound.on)
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) viewer.stop()
  else if (!ar) viewer.start()
})

viewer.start()
;(window as unknown as { started: boolean }).started = true
void choose(current).then(() => {
  // Alvast klaarzetten, zodat AR na de tik meteen start
  if (mobile) setTimeout(() => void loadEngine().catch(() => {}), 1500)
})
if (params.has('debug')) (window as unknown as { viewer: Viewer }).viewer = viewer
