import type { Soundscape } from './scenes/world'

const base = import.meta.env.BASE_URL
const FADE = 2.5

/**
 * Geluid bij de werelden: een achtergrond die rondloopt en geluiden op het moment dat er iets gebeurt.
 * De bestanden in public/sound komen uit tools/sounds.py.
 */
export class Ambience {
  private ctx?: AudioContext
  private master?: AudioNode
  private out?: GainNode
  private scape?: Soundscape
  private buffers = new Map<string, Promise<AudioBuffer>>()
  private last = 0
  private bedAt = 0
  on = false
  private paused = false

  /** @param clock tijd van de wereld die nu speelt, zodat beeld en geluid gelijk lopen */
  constructor(private clock: () => number) {
    setInterval(() => this.tick(), 60)
    // iOS onderbreekt het geluid bij een telefoontje of als de camera start
    const wake = () => {
      if (this.on && !this.paused && !document.hidden && this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {})
    }
    document.addEventListener('pointerup', wake)
    document.addEventListener('visibilitychange', () => (document.hidden ? void this.ctx?.suspend() : wake()))
  }

  /** Aanzetten moet vanuit een tik gebeuren, anders blijft het op iOS stil. */
  toggle(on = !this.on) {
    if (on === this.on) return
    this.on = on
    if (on) {
      if (!this.ctx) {
        this.ctx = new AudioContext()
        this.master = this.ctx.createDynamicsCompressor()
        this.master.connect(this.ctx.destination)
      }
      if (!this.paused) void this.ctx.resume()
      if (this.scape) this.play(this.scape)
    } else this.silence()
  }

  /** Bevriest ook geluiden die al klinken; ze gaan verder waar ze waren. */
  pause(on: boolean) {
    if (on === this.paused) return
    this.paused = on
    if (on) void this.ctx?.suspend()
    else if (this.on && !document.hidden) void this.ctx?.resume()
  }

  play(scape: Soundscape) {
    this.scape = scape
    if (!this.on || !this.ctx || !this.master) return
    this.silence()
    const c = this.ctx, out = (this.out = c.createGain())
    out.gain.setValueAtTime(0, c.currentTime)
    out.gain.linearRampToValueAtTime(1, c.currentTime + 1.2)
    out.connect(this.master)
    this.last = this.clock()
    this.bedAt = 0
    for (const n of [scape.bed, ...scape.cues.map((q) => q.name)]) this.load(n).catch(() => {})
  }

  private load(name: string) {
    let b = this.buffers.get(name)
    if (!b) {
      b = fetch(`${base}sound/${name}.mp3`).then(async (r) => {
        if (!r.ok) throw new Error(`Geluid ${name} ontbreekt`)
        return this.ctx!.decodeAudioData(await r.arrayBuffer())
      })
      this.buffers.set(name, b)
      b.catch(() => this.buffers.delete(name))
    }
    return b
  }

  private silence() {
    const o = this.out, c = this.ctx
    if (o && c) {
      o.gain.cancelScheduledValues(c.currentTime)
      o.gain.setTargetAtTime(0, c.currentTime, 0.15)
      setTimeout(() => o.disconnect(), 900)
    }
    this.out = undefined
  }

  private tick() {
    const { ctx, out, scape } = this
    if (!ctx || !out || !scape || ctx.state !== 'running') return
    // De achtergrond vloeit telkens over in een nieuwe start, zo hoor je geen naad
    if (ctx.currentTime >= this.bedAt) {
      this.bedAt = Infinity
      this.load(scape.bed).then((b) => {
        if (this.out !== out) return
        const t = ctx.currentTime, g = this.start(b, out, 0, t)
        g.gain.linearRampToValueAtTime(scape.volume, t + FADE)
        g.gain.setValueAtTime(scape.volume, t + b.duration - FADE)
        g.gain.linearRampToValueAtTime(0, t + b.duration)
        this.bedAt = t + b.duration - FADE
      }).catch(() => (this.bedAt = ctx.currentTime + 5))
    }
    const now = this.clock(), before = this.last
    this.last = now
    if (now <= before || now - before > 1) return
    for (const q of scape.cues) {
      if (Math.floor((now - q.at) / q.every) <= Math.floor((before - q.at) / q.every)) continue
      this.load(q.name).then((b) => {
        // Kwam het bestand te laat binnen, dan hoort het niet meer bij het beeld
        if (this.out === out && this.clock() - now < 0.6) this.start(b, out, q.volume, ctx.currentTime)
      }).catch(() => {})
    }
  }

  private start(buffer: AudioBuffer, out: AudioNode, volume: number, at: number) {
    const s = this.ctx!.createBufferSource(), g = this.ctx!.createGain()
    s.buffer = buffer
    g.gain.setValueAtTime(volume, at)
    s.connect(g).connect(out)
    s.start(at)
    return g
  }
}
