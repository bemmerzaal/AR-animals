import type { World } from './scenes/world'

/** Achtergrondgeluid, volledig berekend. Geen audiobestanden nodig. */
export class Ambience {
  private ctx?: AudioContext
  private out?: GainNode
  private stopFns: (() => void)[] = []
  private kind: World['sound'] = 'none'
  on = false

  toggle(on = !this.on) {
    this.on = on
    if (on) {
      this.ctx ??= new AudioContext()
      void this.ctx.resume()
      this.play(this.kind)
    } else this.silence()
  }

  play(kind: World['sound']) {
    this.kind = kind
    if (!this.on || !this.ctx) return
    this.silence()
    const c = this.ctx
    const out = (this.out = c.createGain())
    out.gain.setValueAtTime(0, c.currentTime)
    out.gain.linearRampToValueAtTime(1, c.currentTime + 1.2)
    out.connect(c.destination)
    if (kind === 'savanna') {
      this.noise(420, 'lowpass', 0.05, 0.13)
      this.every(260, () => this.chirp(4300 + Math.random() * 260, 0.012))
      this.every(5200, () => this.bird())
    } else if (kind === 'reef') {
      this.noise(190, 'lowpass', 0.22, 0.09)
      this.every(420, () => this.bubble())
      this.every(7000, () => this.call(620, 880, 0.9))
    } else if (kind === 'polar') {
      this.noise(560, 'bandpass', 0.16, 0.17)
      this.every(1400, () => this.bubble(0.025))
      this.every(6500, () => this.call(900, 1450, 0.7))
    }
  }

  private silence() {
    this.stopFns.forEach((f) => f())
    this.stopFns = []
    const o = this.out, c = this.ctx
    if (o && c) {
      o.gain.setTargetAtTime(0, c.currentTime, 0.15)
      setTimeout(() => o.disconnect(), 800)
    }
    this.out = undefined
  }

  private every(ms: number, fn: () => void) {
    let id = 0
    const next = () => {
      id = window.setTimeout(() => {
        fn()
        next()
      }, ms * (0.5 + Math.random()))
    }
    next()
    this.stopFns.push(() => clearTimeout(id))
  }

  private noise(freq: number, type: BiquadFilterType, vol: number, rate: number) {
    const c = this.ctx!
    const buf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate)
    const d = buf.getChannelData(0)
    let b = 0
    for (let i = 0; i < d.length; i++) d[i] = b = b * 0.97 + (Math.random() * 2 - 1) * 0.22
    // Naadloos rondlopen
    for (let i = 0; i < 4000; i++) d[i] = d[i] * (i / 4000) + d[d.length - 4000 + i] * (1 - i / 4000)
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain()
    s.buffer = buf
    s.loop = true
    s.loopEnd = 4 - 4000 / c.sampleRate
    f.type = type
    f.frequency.value = freq
    g.gain.value = vol
    l.frequency.value = rate
    lg.gain.value = vol * 0.45
    l.connect(lg).connect(g.gain)
    s.connect(f).connect(g).connect(this.out!)
    s.start()
    l.start()
    this.stopFns.push(() => {
      s.stop(c.currentTime + 0.8)
      l.stop(c.currentTime + 0.8)
    })
  }

  private tone(f0: number, f1: number, dur: number, vol: number, delay = 0, type: OscillatorType = 'sine') {
    if (!this.out) return
    const c = this.ctx!, t = c.currentTime + delay
    const o = c.createOscillator(), g = c.createGain()
    o.type = type
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + dur)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.3))
    g.gain.exponentialRampToValueAtTime(1e-4, t + dur)
    o.connect(g).connect(this.out)
    o.start(t)
    o.stop(t + dur + 0.02)
  }
  private chirp(f: number, v: number) {
    for (let i = 0; i < 3; i++) this.tone(f, f * 0.98, 0.028, v, i * 0.04)
  }
  private bird() {
    const f = 1500 + Math.random() * 900
    for (let i = 0; i < 4; i++) this.tone(f * 1.2, f * 0.85, 0.13, 0.02, i * 0.2)
  }
  private bubble(v = 0.045) {
    const f = 280 + Math.random() * 500
    this.tone(f, f * 2.1, 0.09 + Math.random() * 0.07, v)
  }
  private call(a: number, b: number, d: number) {
    this.tone(a, b, d, 0.018)
    this.tone(b, a * 0.9, d * 0.8, 0.014, d)
  }
}
