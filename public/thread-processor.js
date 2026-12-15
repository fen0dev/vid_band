/**
 * 0 corda, 1 arpa, 4 chitarra, 5 elettrica — Karplus-Strong.
 * 2 arco — the same waveguide, bowed. 3 campana — parziali inarmonici.
 * L'elettrica satura un po'. La batteria è un drum-set sintetico, un colpo per pezzo.
 */
class ThreadVoice {
  constructor() {
    this.buf = new Float32Array(4096)
    this.write = 0
    this.delay = 200
    this.lp = 0
    this.noise = 0
    this.phases = new Float32Array(6)
    this.amps = new Float32Array(6)
    this.kind = 0
    this.freq = 220
    this.cents = 0
    this.bright = 0.3
    this.pan = 0
    this.bow = 0
    this.damp = 0
    this.target = 0
    this.g = 0
    this.gen = 0
    this.dcX = 0
    this.dcY = 0
  }
}

const BELL_RATIOS = [1, 2.0, 2.41, 2.99, 3.96, 5.18]
const BELL_T60 = [5.4, 3.5, 2.4, 1.85, 1.35, 1.05]
const BELL_AMP = [1, 0.52, 0.3, 0.2, 0.13, 0.08]
const KIND_GAIN = [0.36, 0.32, 0.3, 0.42, 0.34, 0.26]

class ThreadProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.voices = new Map()
    this.gen = 0
    this.block = 0
    this.body = new Float32Array(1024)
    this.bodyW = 0
    this.bodyLen = Math.max(40, Math.round(sampleRate / 180))
    this.drums = []
    for (let i = 0; i < 16; i++) {
      this.drums.push({ age: 1e9, phase: 0, phase2: 0, noise: 0, piece: 'snare', gain: 0, pan: 0 })
    }
    this.pianos = []
    for (let i = 0; i < 16; i++) {
      this.pianos.push({ age: 1e9, freq: 440, cents: 0, gain: 0, pan: 0, phases: new Float32Array(7) })
    }
    this.port.onmessage = (event) => this.onMessage(event.data)
  }

  ensure(id) {
    let voice = this.voices.get(id)
    if (!voice) {
      voice = new ThreadVoice()
      voice.id = id
      this.voices.set(id, voice)
    }
    return voice
  }

  onMessage(msg) {
    if (!msg) return
    if (msg.type === 'drum') {
      this.hitDrum(msg)
      return
    }
    if (msg.type === 'piano') {
      this.hitPiano(msg)
      return
    }
    if (msg.type === 'pluck') {
      const voice = this.ensure(msg.id)
      voice.kind = msg.kind
      voice.freq = msg.freq
      voice.cents = msg.cents || 0
      voice.pan = msg.pan
      this.pluck(voice, msg.strength, msg.pos)
      if (voice.id >= 900000) {
        voice.g = 1
        voice.target = 1
      }
      return
    }
    if (msg.type !== 'frame') return
    this.gen += 1
    const list = msg.voices || []
    for (let i = 0; i < list.length; i++) {
      const v = list[i]
      const voice = this.ensure(v.id)
      if (voice.kind !== v.kind) {
        voice.buf.fill(0)
        voice.amps.fill(0)
        voice.lp = 0
      }
      voice.kind = v.kind
      voice.freq = v.freq
      voice.cents = v.cents
      voice.bright = v.bright
      voice.pan = v.pan
      voice.bow = v.bow
      voice.damp = v.damp
      voice.target = v.amp
      voice.gen = this.gen
    }
    for (const voice of this.voices.values()) {
      if (voice.gen !== this.gen && voice.id < 900000) {
        voice.target = 0
        voice.g = 0
        voice.bow = 0
      }
    }
  }

  pluck(voice, strength, pos) {
    const s = Math.max(0.05, Math.min(1, strength))
    const p = Math.max(0.08, Math.min(0.92, pos))
    if (voice.kind === 3) {
      for (let i = 0; i < 6; i++) voice.amps[i] = s * (1 - i * 0.06)
      return
    }
    const n = Math.max(12, Math.min(voice.buf.length - 8, Math.round(sampleRate / Math.max(48, voice.freq))))
    voice.delay = n
    voice.buf.fill(0)
    voice.lp = 0
    let noise = 0
    const cutoff = voice.kind === 4 ? 0.4 : voice.kind === 1 || voice.kind === 5 ? 0.86 : 0.48
    for (let i = 0; i < n; i++) {
      noise += cutoff * ((Math.random() * 2 - 1) - noise)
      const env = Math.sin(Math.PI * (i + 0.5) / n)
      const comb = Math.sin(Math.PI * (0.2 + p * 0.75) * (i / n))
      voice.buf[i] = noise * env * (0.3 + 0.7 * Math.abs(comb)) * s
    }
    voice.write = n
  }

  bell(voice) {
    const f = voice.freq * Math.pow(2, voice.cents / 1200)
    let y = 0
    const bright = 0.4 + voice.bright * 0.85
    for (let i = 0; i < 6; i++) {
      voice.amps[i] *= Math.pow(10, -3 / (BELL_T60[i] * sampleRate))
      voice.phases[i] += (2 * Math.PI * f * BELL_RATIOS[i]) / sampleRate
      if (voice.phases[i] > Math.PI * 2) voice.phases[i] -= Math.PI * 2
      const tilt = i === 0 ? 1 : bright
      y += Math.sin(voice.phases[i]) * voice.amps[i] * BELL_AMP[i] * tilt
    }
    return y * 0.48
  }

  waveguide(voice) {
    const rate = Math.pow(2, voice.cents / 1200)
    const target = sampleRate / Math.max(48, voice.freq * rate)
    voice.delay += (target - voice.delay) * 0.0018
    if (voice.delay < 8) voice.delay = 8
    if (voice.delay > voice.buf.length - 4) voice.delay = voice.buf.length - 4
    const y = readDelay(voice.buf, voice.write, voice.delay)
    let pole = 0.4 + voice.bright * 0.52
    let t60 = 3.15
    if (voice.kind === 1) {
      pole = 0.64 + voice.bright * 0.32
      t60 = 0.7
    } else if (voice.kind === 2) t60 = 0.4
    else if (voice.kind === 4) {
      pole = 0.46 + voice.bright * 0.25
      t60 = 2.15
    } else if (voice.kind === 5) {
      pole = 0.82 + voice.bright * 0.16
      t60 = 5.2
    }
    const filtered = voice.lp + pole * (y - voice.lp)
    voice.lp = filtered
    const freqNow = sampleRate / voice.delay
    let loop = Math.pow(10, -3 / (Math.max(50, freqNow) * t60))
    if (voice.damp > 0.5) loop *= 0.8
    let excite = 0
    if (voice.kind === 2 && voice.bow > 0.001) {
      voice.noise += 0.42 * ((Math.random() * 2 - 1) - voice.noise)
      excite = voice.noise * voice.bow * 0.15
    }
    voice.buf[voice.write] = filtered * loop + excite
    voice.write += 1
    if (voice.write >= voice.buf.length) voice.write = 0
    return filtered
  }

  process(_inputs, outputs) {
    const left = outputs[0] && outputs[0][0]
    if (!left) return true
    const right = (outputs[0] && outputs[0][1]) || left
    const n = left.length
    for (let i = 0; i < n; i++) {
      let sumL = 0
      let sumR = 0
      for (const voice of this.voices.values()) {
        voice.g += (voice.target - voice.g) * 0.004
        if (voice.g < 0.0008 && voice.target < 0.0008 && voice.bow < 0.001) continue
        let sample = voice.kind === 3 ? this.bell(voice) : this.waveguide(voice)
        if (voice.kind === 5) sample = Math.tanh(sample * 2.6) * 0.62
        if (!Number.isFinite(sample)) {
          sample = 0
          voice.lp = 0
        }
        const dc = sample - voice.dcX + 0.995 * voice.dcY
        voice.dcX = sample
        voice.dcY = dc
        sample = dc * KIND_GAIN[voice.kind] * voice.g
        const angle = (voice.pan * 0.5 + 0.5) * Math.PI * 0.5
        sumL += sample * Math.cos(angle)
        sumR += sample * Math.sin(angle)
      }
      for (let d = 0; d < this.drums.length; d++) {
        const drum = this.drums[d]
        if (drum.age > sampleRate * 2.4) continue
        const hit = drumSample(drum, sampleRate)
        drum.age += 1
        if (!Number.isFinite(hit)) continue
        const angle = (drum.pan * 0.5 + 0.5) * Math.PI * 0.5
        sumL += hit * Math.cos(angle)
        sumR += hit * Math.sin(angle)
      }
      for (let p = 0; p < this.pianos.length; p++) {
        const tone = this.pianos[p]
        if (tone.age > sampleRate * 4) continue
        const hit = pianoSample(tone, sampleRate)
        tone.age += 1
        if (!Number.isFinite(hit)) continue
        const angle = (tone.pan * 0.5 + 0.5) * Math.PI * 0.5
        sumL += hit * Math.cos(angle)
        sumR += hit * Math.sin(angle)
      }
      const read = (this.bodyW - this.bodyLen + this.body.length) % this.body.length
      const delayed = this.body[read]
      const mono = (sumL + sumR) * 0.5
      this.body[this.bodyW] = delayed * 0.86 + mono * 0.22
      this.bodyW = (this.bodyW + 1) % this.body.length
      const body = delayed * 0.2
      left[i] = Math.tanh((sumL + body) * 1.2)
      if (right !== left) right[i] = Math.tanh((sumR + body) * 1.2)
    }
    this.block += 1
    if (this.block % 32 === 0) {
      for (const [id, voice] of this.voices) {
        if (voice.g < 0.0008 && voice.target < 0.0008 && voice.gen !== this.gen) this.voices.delete(id)
      }
    }
    return true
  }

  hitDrum(msg) {
    let slot = null
    let oldest = -1
    for (let i = 0; i < this.drums.length; i++) {
      const drum = this.drums[i]
      if (drum.age > sampleRate * 1.6) {
        slot = drum
        break
      }
      if (drum.age > oldest) {
        oldest = drum.age
        slot = drum
      }
    }
    slot.age = 0
    slot.phase = 0
    slot.phase2 = 0
    slot.noise = 0
    slot.piece = msg.piece || 'snare'
    slot.gain = Math.max(0.2, Math.min(1, msg.strength || 0.7))
    slot.pan = Math.max(-1, Math.min(1, msg.pan || 0))
  }

  hitPiano(msg) {
    let slot = this.pianos[0]
    for (let i = 0; i < this.pianos.length; i++) {
      if (this.pianos[i].age > slot.age) slot = this.pianos[i]
    }
    slot.age = 0
    slot.freq = Math.max(40, msg.freq || 440)
    slot.cents = msg.cents || 0
    slot.gain = Math.max(0.25, Math.min(1, msg.strength || 0.7))
    slot.pan = Math.max(-1, Math.min(1, msg.pan || 0))
    slot.phases.fill(0)
  }
}

function pianoSample(tone, sr) {
  const t = tone.age / sr
  const f0 = tone.freq * Math.pow(2, tone.cents / 1200)
  let y = 0
  const stiff = 0.00032
  for (let i = 1; i <= 6; i++) {
    const freq = f0 * i * Math.sqrt(1 + stiff * i * i)
    tone.phases[i] += (2 * Math.PI * freq) / sr
    const decay = Math.exp(-t * (0.85 + i * 0.72) * Math.max(0.55, f0 / 520))
    y += Math.sin(tone.phases[i]) * decay * (i === 1 ? 1 : 0.32 / i)
  }
  const hammer = (Math.random() * 2 - 1) * Math.exp(-t * 95) * 0.16
  return (y + hammer) * tone.gain * 0.34
}

function drumSample(drum, sr) {
  const t = drum.age / sr
  const n = Math.random() * 2 - 1
  drum.noise = drum.noise * 0.62 + n * 0.38
  const g = drum.gain
  if (drum.piece === 'kick') {
    const f = 40 + 150 * Math.exp(-t * 24)
    drum.phase += (2 * Math.PI * f) / sr
    const body = Math.sin(drum.phase) * Math.exp(-t * 6.2)
    const click = n * Math.exp(-t * 210)
    return (body * 0.95 + click * 0.22) * g * 0.85
  }
  if (drum.piece === 'snare') {
    const f = 186 * (1 + 0.35 * Math.exp(-t * 36))
    drum.phase += (2 * Math.PI * f) / sr
    const body = Math.sin(drum.phase) * Math.exp(-t * 18)
    const wires = drum.noise * Math.exp(-t * 11)
    return (body * 0.42 + wires * 0.72) * g * 0.7
  }
  if (drum.piece === 'hat') {
    drum.phase += (2 * Math.PI * 4200) / sr
    drum.phase2 += (2 * Math.PI * 6100) / sr
    const metal = Math.sin(drum.phase) * 0.25 + Math.sin(drum.phase2) * 0.18
    const open = drum.gain > 0.82 ? 9 : 32
    return (metal + n * 0.55) * Math.exp(-t * open) * g * 0.42
  }
  if (drum.piece === 'crash' || drum.piece === 'ride') {
    const fund = drum.piece === 'ride' ? 360 : 280
    const decay = drum.piece === 'ride' ? 2.3 : 1.35
    drum.phase += (2 * Math.PI * fund) / sr
    drum.phase2 += (2 * Math.PI * fund * 1.52) / sr
    const metal = Math.sin(drum.phase) * 0.28 + Math.sin(drum.phase * 2.37) * 0.16 + Math.sin(drum.phase2) * 0.2
    const wash = drum.noise * 0.45
    const bell = drum.piece === 'ride' ? Math.sin(drum.phase * 2.9) * Math.exp(-t * 6) * 0.2 : 0
    return (metal + wash + bell) * Math.exp(-t * decay) * g * 0.38
  }
  const base = drum.piece === 'tom1' ? 210 : drum.piece === 'floor' ? 96 : 148
  const f = base * (1 + 0.55 * Math.exp(-t * 28))
  drum.phase += (2 * Math.PI * f) / sr
  const body = Math.sin(drum.phase) * Math.exp(-t * (drum.piece === 'floor' ? 5.5 : 7.2))
  const tap = n * Math.exp(-t * 80)
  return (body * 0.8 + tap * 0.22) * g * 0.72
}

function readDelay(buf, write, delay) {
  const len = buf.length
  let r = write - delay
  let i = Math.floor(r)
  let f = r - i
  if (f < 0) {
    f += 1
    i -= 1
  }
  i = ((i % len) + len) % len
  const j = (i + 1) % len
  return buf[i] * (1 - f) + buf[j] * f
}

registerProcessor('thread-processor', ThreadProcessor)
