import { inScale, noteName } from './pitch'
import type { Rect, ScaleId } from './types'

export type PianoKey = {
  midi: number
  name: string
  black: boolean
  x: number
  y: number
  w: number
  h: number
  energy: number
  serial: number
  strength: number
  scaleTone: boolean
  tonic: boolean
}

const WHITE = [0, 2, 4, 5, 7, 9, 11]

function whiteMidi(index: number) {
  const octave = Math.floor(index / 7)
  return 60 + octave * 12 + WHITE[index % 7]
}

/** Two octaves, C4 to C6, blacks sitting on the white gaps. */
export function makePiano(): PianoKey[] {
  const keys: PianoKey[] = []
  for (let i = 0; i < 15; i++) {
    const midi = whiteMidi(i)
    keys.push(blank(midi, false))
    if (i < 14 && whiteMidi(i + 1) - midi === 2) keys.push(blank(midi + 1, true))
  }
  return keys
}

function blank(midi: number, black: boolean): PianoKey {
  return {
    midi,
    name: noteName(midi),
    black,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    energy: 0,
    serial: 0,
    strength: 0,
    scaleTone: false,
    tonic: false,
  }
}

export function placePiano(keys: PianoKey[], rect: Rect, scale: ScaleId, root: number) {
  const whites = keys.filter((key) => !key.black)
  const span = rect.w * 0.92
  const width = span / whites.length
  const x0 = rect.x + rect.w * 0.04
  const y = rect.y + rect.h * 0.22
  const height = rect.h * 0.5
  const pc = ((root % 12) + 12) % 12
  whites.forEach((key, index) => {
    key.x = x0 + index * width
    key.y = y
    key.w = width
    key.h = height
    key.scaleTone = inScale(key.midi, scale, root)
    key.tonic = ((key.midi % 12) + 12) % 12 === pc
  })
  for (const key of keys) {
    if (!key.black) continue
    const left = whites.find((white) => white.midi === key.midi - 1)
    if (!left) continue
    const bw = width * 0.58
    const bh = height * 0.58
    key.x = left.x + left.w - bw * 0.5
    key.y = y
    key.w = bw
    key.h = bh
    key.scaleTone = inScale(key.midi, scale, root)
    key.tonic = ((key.midi % 12) + 12) % 12 === pc
  }
}

export function keyAt(x: number, y: number, keys: PianoKey[]) {
  for (const key of keys) {
    if (!key.black) continue
    if (inside(x, y, key)) return key
  }
  for (const key of keys) {
    if (key.black) continue
    if (inside(x, y, key)) return key
  }
  return null
}

function inside(x: number, y: number, key: PianoKey) {
  return x >= key.x && y >= key.y && x <= key.x + key.w && y <= key.y + key.h
}
