import type { Playable } from '../compose'
import type { KitPiece } from '../kit'
import type { PianoKey } from '../piano'
import type { Thread } from '../sim'
import type { Settings, VoiceId } from '../types'

const KIND: Record<VoiceId, number> = {
  string: 0,
  harp: 1,
  bow: 2,
  bell: 3,
  guitar: 4,
  electric: 5,
  drums: 0,
  piano: 0,
}

export class AudioEngine {
  private ctx: AudioContext | null = null
  private node: AudioWorkletNode | null = null
  private dry: GainNode | null = null
  private send: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private wave = new Float32Array(1024)
  private lastPluck = new Map<number, number>()
  private lastDrum = new Map<string, number>()
  private lastPiano = new Map<number, number>()
  private loopSlot = 0
  error = ''

  async start() {
    const ctx = new AudioContext()
    this.ctx = ctx
    await ctx.resume()
    await ctx.audioWorklet.addModule('/thread-processor.js')
    const node = new AudioWorkletNode(ctx, 'thread-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    const dry = ctx.createGain()
    const send = ctx.createGain()
    const sum = ctx.createGain()
    const conv = ctx.createConvolver()
    conv.buffer = makeImpulse(ctx)
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -12
    comp.knee.value = 8
    comp.ratio.value = 6
    comp.attack.value = 0.003
    comp.release.value = 0.2
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.75
    node.connect(dry)
    node.connect(send)
    dry.connect(sum)
    send.connect(conv)
    conv.connect(sum)
    sum.connect(comp)
    comp.connect(ctx.destination)
    comp.connect(analyser)
    this.node = node
    this.dry = dry
    this.send = send
    this.analyser = analyser
    this.wave = new Float32Array(analyser.fftSize)
  }

  sync(threads: Thread[], kit: KitPiece[], piano: PianoKey[], settings: Settings) {
    const ctx = this.ctx
    const node = this.node
    if (!ctx || !node || !this.dry || !this.send) return
    if (ctx.state === 'suspended') void ctx.resume()
    const now = ctx.currentTime
    this.dry.gain.setTargetAtTime(settings.gain, now, 0.03)
    this.send.gain.setTargetAtTime(settings.space * 0.55 * settings.gain, now, 0.05)

    const solo = threads.some((t) => t.solo && !t.dismissing)
    const alive = new Set<number>()
    const voices = []
    for (const t of threads) {
      alive.add(t.id)
      const prev = this.lastPluck.get(t.id) ?? 0
      if (t.pluckSerial !== prev) {
        this.lastPluck.set(t.id, t.pluckSerial)
        if (t.pluckSerial > 0) {
          node.port.postMessage({
            type: 'pluck',
            id: t.id,
            kind: t.voice === 'drums' ? 0 : KIND[t.voice],
            freq: t.freq,
            cents: t.cents,
            strength: t.pluckStrength,
            pos: t.pluckPos,
            pan: panOf(t),
          })
        }
      }
      let amp = t.muted ? 0 : 1
      if (solo && !t.solo) amp = 0
      amp *= t.fade
      const frozen = t.frozenA && t.frozenB
      voices.push({
        id: t.id,
        kind: t.voice === 'drums' ? 0 : KIND[t.voice],
        freq: t.freq,
        cents: t.cents,
        bright: t.brightness,
        pan: panOf(t),
        bow: t.voice === 'bow' ? t.bow : 0,
        damp: t.dismissing || frozen ? 1 : 0,
        amp,
      })
    }
    for (const id of this.lastPluck.keys()) {
      if (!alive.has(id)) this.lastPluck.delete(id)
    }
    const heard = new Set<string>()
    for (const piece of kit) {
      heard.add(piece.id)
      const prev = this.lastDrum.get(piece.id) ?? 0
      if (piece.serial === prev) continue
      this.lastDrum.set(piece.id, piece.serial)
      if (piece.serial > 0) {
        node.port.postMessage({
          type: 'drum',
          piece: piece.id,
          strength: piece.strength,
          pan: Math.max(-1, Math.min(1, (piece.x - 0.5) * 1.5)),
        })
      }
    }
    for (const id of this.lastDrum.keys()) {
      if (!heard.has(id)) this.lastDrum.delete(id)
    }
    const heardKeys = new Set<number>()
    for (const key of piano) {
      heardKeys.add(key.midi)
      const prev = this.lastPiano.get(key.midi) ?? 0
      if (key.serial === prev) continue
      this.lastPiano.set(key.midi, key.serial)
      if (key.serial > 0) {
        node.port.postMessage({
          type: 'piano',
          freq: 440 * Math.pow(2, (key.midi - 69) / 12),
          cents: 0,
          strength: key.strength,
          pan: Math.max(-1, Math.min(1, (key.x - 0.5) * 1.5)),
        })
      }
    }
    for (const midi of this.lastPiano.keys()) {
      if (!heardKeys.has(midi)) this.lastPiano.delete(midi)
    }
    node.port.postMessage({ type: 'frame', voices })
  }

  perform(events: Playable[]) {
    const node = this.node
    if (!node) return
    for (const event of events) {
      if (event.kind === 'note' && event.voice === 'piano') {
        node.port.postMessage({
          type: 'piano',
          freq: event.freq,
          cents: event.cents,
          strength: event.strength,
          pan: event.pan,
        })
        continue
      }
      if (event.kind === 'drum') {
        node.port.postMessage({
          type: 'drum',
          piece: event.piece,
          strength: event.strength,
          pan: event.pan,
        })
        continue
      }
      this.loopSlot = (this.loopSlot + 1) % 32
      node.port.postMessage({
        type: 'pluck',
        id: 900000 + this.loopSlot,
        kind: KIND[event.voice],
        freq: event.freq,
        cents: event.cents,
        strength: event.strength,
        pos: event.pos,
        pan: event.pan,
      })
    }
  }

  click(downbeat: boolean) {
    const ctx = this.ctx
    if (!ctx) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.value = downbeat ? 1568 : 1174
    const now = ctx.currentTime
    gain.gain.setValueAtTime(downbeat ? 0.07 : 0.035, now)
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.035)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.04)
  }

  level() {
    const analyser = this.analyser
    if (!analyser) return 0
    analyser.getFloatTimeDomainData(this.wave)
    let s = 0
    for (let i = 0; i < this.wave.length; i++) s += this.wave[i] * this.wave[i]
    return Math.sqrt(s / this.wave.length)
  }
}

function panOf(t: Thread) {
  const x = (t.ax + t.bx) * 0.5
  return Math.max(-1, Math.min(1, (x - 0.5) * 1.6))
}

function makeImpulse(ctx: AudioContext) {
  const rate = ctx.sampleRate
  const len = Math.floor(rate * 1.45)
  const buf = ctx.createBuffer(2, len, rate)
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c)
    for (let i = 0; i < len; i++) {
      const t = i / len
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.7)
    }
  }
  return buf
}
