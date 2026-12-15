import type { PieceId } from './kit'
import { midiFromDegree } from './pitch'
import type { ScaleId, VoiceId } from './types'
import { ROOTS } from './types'

export const BEATS_PER_BAR = 4
export const LOOP_BARS = 4
const LOOP_BEATS = LOOP_BARS * BEATS_PER_BAR
const SIXTEENTH = 0.25
const MAX_EVENTS = 512

export const CADENCES = [
  { id: 'axis', name: 'I–V–vi–IV', steps: [0, 7, 9, 5], numerals: ['I', 'V', 'vi', 'IV'] },
  { id: 'fifties', name: 'I–vi–IV–V', steps: [0, 9, 5, 7], numerals: ['I', 'vi', 'IV', 'V'] },
  { id: 'andalusian', name: 'i–VII–VI–V', steps: [0, 10, 8, 7], numerals: ['i', 'VII', 'VI', 'V'] },
] as const

export type CadenceId = (typeof CADENCES)[number]['id']

export type NoteEvent = {
  beat: number
  voice: VoiceId
  midi: number
  degree: number | null
  chordPc: number
  cents: number
  strength: number
  pos: number
  pan: number
}

export type DrumEvent = {
  beat: number
  piece: PieceId
  strength: number
  pan: number
}

export type TakeEvent = NoteEvent | DrumEvent

export type PlayNote = {
  kind: 'note'
  voice: VoiceId
  freq: number
  cents: number
  strength: number
  pos: number
  pan: number
}

export type PlayDrum = {
  kind: 'drum'
  piece: PieceId
  strength: number
  pan: number
}

export type Playable = PlayNote | PlayDrum

type HeardNote = { serial: number }
type HeardDrum = { serial: number }

function mod(value: number, length: number) {
  const m = value % length
  return m < 0 ? m + length : m
}

export function shiftedMidi(midi: number, fromPc: number, toPc: number) {
  const delta = ((toPc - fromPc + 18) % 12) - 6
  return midi + delta
}

export function midiToHz(midi: number) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

export class Piece {
  bpm = 96
  harmony = false
  click = false
  quantize = true
  recording = false
  armed = false
  cadence: CadenceId = 'axis'
  events: TakeEvent[] = []

  private epoch = 0
  private started = false
  private lastBeat = 0
  private lastTap = 0
  private notes = new Map<number, HeardNote>()
  private drums = new Map<string, HeardDrum>()
  private piano = new Map<number, HeardNote>()

  beatNow(now: number) {
    if (!this.started) return 0
    return ((now - this.epoch) / 1000) * (this.bpm / 60)
  }

  phase(now: number) {
    return mod(this.beatNow(now), LOOP_BEATS)
  }

  barIndex(now: number) {
    return Math.floor(this.phase(now) / BEATS_PER_BAR) % this.steps().length
  }

  steps() {
    return CADENCES.find((item) => item.id === this.cadence)?.steps ?? CADENCES[0].steps
  }

  numerals() {
    return CADENCES.find((item) => item.id === this.cadence)?.numerals ?? CADENCES[0].numerals
  }

  chordPc(key: number, now: number) {
    if (!this.harmony) return null
    const step = this.steps()[this.barIndex(now)]
    return (key + step) % 12
  }

  chordPcAt(beat: number, key: number) {
    const bar = Math.floor(beat / BEATS_PER_BAR) % this.steps().length
    return (key + this.steps()[bar]) % 12
  }

  setBpm(bpm: number, now: number) {
    const beat = this.beatNow(now)
    this.bpm = Math.max(60, Math.min(180, bpm))
    if (this.started) this.epoch = now - (beat / (this.bpm / 60)) * 1000
  }

  tap(now: number) {
    const gap = now - this.lastTap
    this.lastTap = now
    if (gap >= 250 && gap <= 1500) this.setBpm(60000 / gap, now)
  }

  toggleRecord(now: number) {
    if (this.recording || this.armed) {
      this.recording = false
      this.armed = false
      return
    }
    if (this.events.length === 0) {
      this.epoch = now
      this.started = true
      this.lastBeat = 0
      this.recording = true
      return
    }
    this.armed = true
  }

  toggleHarmony() {
    this.harmony = !this.harmony
  }

  toggleClick() {
    this.click = !this.click
  }

  toggleQuantize() {
    this.quantize = !this.quantize
  }

  setCadence(id: CadenceId) {
    this.cadence = id
  }

  clear() {
    this.events = []
    this.recording = false
    this.armed = false
  }

  /** Move the clock, fire the click on each beat, and return what the loop should play. */
  advance(now: number, onClick: (downbeat: boolean) => void): { from: number; to: number } {
    if (!this.started) {
      this.epoch = now
      this.started = true
      this.lastBeat = 0
    }
    const beat = this.beatNow(now)
    const prev = this.lastBeat
    this.lastBeat = beat
    if (this.click && beat > prev) {
      const first = Math.floor(prev) + 1
      const last = Math.floor(beat)
      const span = Math.min(last, first + 4)
      for (let i = first; i <= span; i++) onClick(mod(i, BEATS_PER_BAR) === 0)
    }
    if (this.armed && Math.floor(beat / BEATS_PER_BAR) !== Math.floor(prev / BEATS_PER_BAR)) {
      this.armed = false
      this.recording = true
    }
    return { from: prev, to: beat }
  }

  due(from: number, to: number, key: number, scale: ScaleId): Playable[] {
    const hits = eventsBetween(this.events, from, to, LOOP_BEATS)
    return hits.map((event) => this.resolve(event, key, scale))
  }

  capture(
    notes: { id: number; voice: VoiceId; degree: number | null; freq: number; cents: number; pluckSerial: number; pluckStrength: number; pluckPos: number; ax: number; bx: number; muted: boolean; dismissing: boolean }[],
    drums: { id: string; serial: number; strength: number; x: number }[],
    piano: { midi: number; serial: number; strength: number; x: number }[],
    now: number,
    key: number,
    chordPc: number | null,
  ) {
    const beat = this.recording ? this.place(this.phase(now)) : 0
    const pc = chordPc ?? key
    for (const note of notes) {
      const prev = this.notes.get(note.id)?.serial ?? 0
      if (note.pluckSerial !== prev) {
        this.notes.set(note.id, { serial: note.pluckSerial })
        if (this.recording && note.pluckSerial > 0 && !note.muted && !note.dismissing && note.voice !== 'drums' && note.voice !== 'piano') {
          const midi = Math.round(69 + 12 * Math.log2(Math.max(20, note.freq) / 440))
          this.write({
            beat,
            voice: note.voice,
            midi,
            degree: note.degree,
            chordPc: pc,
            cents: note.cents,
            strength: note.pluckStrength,
            pos: note.pluckPos,
            pan: Math.max(-1, Math.min(1, ((note.ax + note.bx) * 0.5 - 0.5) * 1.6)),
          })
        }
      }
    }
    for (const key of piano) {
      const prev = this.piano.get(key.midi)?.serial ?? 0
      if (key.serial === prev) continue
      this.piano.set(key.midi, { serial: key.serial })
      if (this.recording && key.serial > 0) {
        this.write({
          beat,
          voice: 'piano',
          midi: key.midi,
          degree: null,
          chordPc: pc,
          cents: 0,
          strength: key.strength,
          pos: 0.5,
          pan: Math.max(-1, Math.min(1, (key.x - 0.5) * 1.5)),
        })
      }
    }
    for (const drum of drums) {
      const prev = this.drums.get(drum.id)?.serial ?? 0
      if (drum.serial !== prev) {
        this.drums.set(drum.id, { serial: drum.serial })
        if (this.recording && drum.serial > 0) {
          this.write({
            beat,
            piece: drum.id as PieceId,
            strength: drum.strength,
            pan: Math.max(-1, Math.min(1, (drum.x - 0.5) * 1.5)),
          })
        }
      }
    }
  }

  view(now: number, key: number) {
    const pc = this.chordPc(key, now)
    const numeral = this.numerals()[this.barIndex(now)]
    const cadence = CADENCES.find((item) => item.id === this.cadence) ?? CADENCES[0]
    return {
      bpm: Math.round(this.bpm),
      bar: this.barIndex(now) + 1,
      beat: Math.floor(mod(this.phase(now), BEATS_PER_BAR)) + 1,
      chord: pc == null ? ROOTS[key] : `${ROOTS[pc]} ${numeral}`,
      harmony: this.harmony,
      recording: this.recording,
      armed: this.armed,
      click: this.click,
      quantize: this.quantize,
      count: this.events.length,
      cadence: cadence.name,
      cadenceId: this.cadence,
    }
  }

  private place(phase: number) {
    if (!this.quantize) return phase
    return mod(Math.round(phase / SIXTEENTH) * SIXTEENTH, LOOP_BEATS)
  }

  private write(event: TakeEvent) {
    const same = this.events.findIndex((item) => sameSlot(item, event))
    if (same >= 0) this.events[same] = event
    else this.events.push(event)
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
  }

  private resolve(event: TakeEvent, key: number, scale: ScaleId): Playable {
    if ('piece' in event) {
      return { kind: 'drum', piece: event.piece, strength: event.strength, pan: event.pan }
    }
    let midi = event.midi
    if (this.harmony && event.degree != null) {
      midi = midiFromDegree(event.degree, scale, this.chordPcAt(event.beat, key)).midi
    } else if (this.harmony) {
      midi = shiftedMidi(event.midi, event.chordPc, this.chordPcAt(event.beat, key))
    }
    return {
      kind: 'note',
      voice: event.voice,
      freq: midiToHz(midi),
      cents: event.cents,
      strength: event.strength,
      pos: event.pos,
      pan: event.pan,
    }
  }
}

export const piece = new Piece()

function sameSlot(a: TakeEvent, b: TakeEvent) {
  if (Math.abs(a.beat - b.beat) > 0.01) return false
  if ('piece' in a || 'piece' in b) {
    return 'piece' in a && 'piece' in b && a.piece === b.piece
  }
  return a.voice === b.voice && a.degree === b.degree && Math.abs(a.midi - b.midi) < 1
}

export function eventsBetween(events: TakeEvent[], from: number, to: number, length: number) {
  if (!(to > from)) return []
  let start = from
  if (to - from >= length) start = to - length + 1e-4
  const a = mod(start, length)
  const b = mod(to, length)
  const wrapped = b < a
  return events.filter((event) => {
    if (!wrapped) return event.beat > a && event.beat <= b
    return event.beat > a || event.beat <= b
  })
}
