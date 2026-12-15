import type { ScaleId } from './types'
import { ROOTS } from './types'

const SCALE_STEPS: Record<ScaleId, number[]> = {
  pentatonic: [0, 2, 4, 7, 9],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
}

export function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

/** Nearest scale degree, returned as a MIDI note close to `midi`. */
export function quantize(midi: number, scale: ScaleId, root: number) {
  const steps = SCALE_STEPS[scale]
  const rounded = Math.round(midi)
  const pc = ((rounded % 12) + 12) % 12
  const rel = (pc - root + 12) % 12
  let best = steps[0]
  let bestD = 99
  for (const step of steps) {
    const raw = Math.abs(step - rel)
    const d = Math.min(raw, 12 - raw)
    if (d < bestD) {
      bestD = d
      best = step
    }
  }
  const target = (best + root) % 12
  const delta = (((target - pc) % 12) + 18) % 12 - 6
  return rounded + delta
}

/** Lowest scale degree sits near D2–E2, then each step walks the scale. */
export function midiFromDegree(degree: number, scale: ScaleId, root: number) {
  const steps = SCALE_STEPS[scale]
  const pc = ((root % 12) + 12) % 12
  let low = 38
  while (((low % 12) + 12) % 12 !== pc) low += 1
  const span = steps.length
  const oct = Math.floor(degree / span)
  const step = steps[((degree % span) + span) % span]
  const midi = low + oct * 12 + step
  return { midi, hz: 440 * Math.pow(2, (midi - 69) / 12), note: noteName(midi) }
}

export function inScale(midi: number, scale: ScaleId, root: number) {
  const rel = (((midi % 12) + 12) % 12 - root + 12) % 12
  return SCALE_STEPS[scale].includes(rel)
}

export function noteName(midi: number) {
  const n = ((midi % 12) + 12) % 12
  const oct = Math.floor(midi / 12) - 1
  return `${ROOTS[n]}${oct}`
}

/**
 * Longer rest length, lower note. The span is C3–C6 before quantization,
 * so a hand-sized pinch sits high and a cross-hand thread sits low.
 */
export function lengthToHz(rest: number, scale: ScaleId, root: number) {
  const t = clamp((rest - 0.045) / (0.62 - 0.045), 0, 1)
  const midi = quantize(84 - t * 36, scale, root)
  const hz = 440 * Math.pow(2, (midi - 69) / 12)
  return { hz, midi, note: noteName(midi) }
}
