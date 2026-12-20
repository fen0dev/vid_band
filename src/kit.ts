export type PieceId = 'crash' | 'hat' | 'tom1' | 'tom2' | 'ride' | 'snare' | 'floor' | 'kick'

export type PieceFamily = 'cymbal' | 'hat' | 'tom' | 'snare' | 'kick'

export type KitPiece = {
  id: PieceId
  name: string
  family: PieceFamily
  x: number
  y: number
  rx: number
  ry: number
  energy: number
  serial: number
  strength: number
}

type Spec = {
  id: PieceId
  name: string
  family: PieceFamily
  u: number
  v: number
  rx: number
  ry: number
}

/** Drummer's view, opened up so each arm has a path between the pieces. */
export const KIT_LAYOUT: Spec[] = [
  { id: 'crash', name: 'Crash', family: 'cymbal', u: 0.12, v: 0.08, rx: 0.105, ry: 0.046 },
  { id: 'ride', name: 'Ride', family: 'cymbal', u: 0.88, v: 0.1, rx: 0.115, ry: 0.048 },
  { id: 'hat', name: 'Charleston', family: 'hat', u: 0.12, v: 0.36, rx: 0.072, ry: 0.032 },
  { id: 'tom1', name: 'Tom acuto', family: 'tom', u: 0.34, v: 0.18, rx: 0.062, ry: 0.046 },
  { id: 'tom2', name: 'Tom medio', family: 'tom', u: 0.66, v: 0.2, rx: 0.07, ry: 0.05 },
  { id: 'snare', name: 'Rullante', family: 'snare', u: 0.38, v: 0.48, rx: 0.08, ry: 0.058 },
  { id: 'floor', name: 'Timpano', family: 'tom', u: 0.84, v: 0.5, rx: 0.09, ry: 0.066 },
  { id: 'kick', name: 'Cassa', family: 'kick', u: 0.5, v: 0.7, rx: 0.12, ry: 0.08 },
]

export function inPiece(x: number, y: number, piece: { x: number; y: number; rx: number; ry: number }) {
  const nx = (x - piece.x) / Math.max(0.012, piece.rx)
  const ny = (y - piece.y) / Math.max(0.012, piece.ry)
  return nx * nx + ny * ny <= 1
}

const KNUCKLES = [5, 9, 13, 17]

type Mark = { x: number; y: number; c?: number }

/** One stick per fist. The shaft follows the wrist-to-knuckle axis, not a fingertip. */
export function stickOf(landmarks: Mark[]): { butt: { x: number; y: number }; tip: { x: number; y: number } } | null {
  const wrist = landmarks[0]
  if (!wrist || (wrist.c ?? 1) < 0.5) return null
  let kx = 0
  let ky = 0
  let n = 0
  for (const index of KNUCKLES) {
    const lm = landmarks[index]
    if (!lm || (lm.c ?? 1) < 0.45) continue
    kx += lm.x
    ky += lm.y
    n += 1
  }
  if (n < 2) return null
  kx /= n
  ky /= n
  const ax = kx - wrist.x
  const ay = ky - wrist.y
  const len = Math.hypot(ax, ay)
  if (len < 0.012) return null
  const ux = ax / len
  const uy = ay / len
  return {
    butt: { x: wrist.x + ux * len * 0.2, y: wrist.y + uy * len * 0.2 },
    tip: { x: kx + ux * len * 2.15, y: ky + uy * len * 2.15 },
  }
}

/** True when the stick tip enters the drum during this step. */
export function strikesPiece(
  prev: { x: number; y: number },
  cur: { x: number; y: number },
  piece: { x: number; y: number; rx: number; ry: number },
) {
  if (inPiece(prev.x, prev.y, piece)) return false
  const steps = 5
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    const x = prev.x + (cur.x - prev.x) * t
    const y = prev.y + (cur.y - prev.y) * t
    if (inPiece(x, y, piece)) return true
  }
  return false
}

/** A drum stroke comes down onto the head. An upward path, or one that starts below the pad, does not count. */
export function strikesFromAbove(
  prev: { x: number; y: number },
  cur: { x: number; y: number },
  piece: { x: number; y: number; rx: number; ry: number },
) {
  if (cur.y <= prev.y) return false
  if (prev.y > piece.y) return false
  return strikesPiece(prev, cur, piece)
}
