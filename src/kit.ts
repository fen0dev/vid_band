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

/** Drummer's view: crash and hat on the left, ride and floor tom on the right, kick in front. */
export const KIT_LAYOUT: Spec[] = [
  { id: 'crash', name: 'Crash', family: 'cymbal', u: 0.16, v: 0.18, rx: 0.125, ry: 0.052 },
  { id: 'ride', name: 'Ride', family: 'cymbal', u: 0.84, v: 0.22, rx: 0.135, ry: 0.056 },
  { id: 'hat', name: 'Charleston', family: 'hat', u: 0.2, v: 0.4, rx: 0.082, ry: 0.036 },
  { id: 'tom1', name: 'Tom acuto', family: 'tom', u: 0.4, v: 0.28, rx: 0.07, ry: 0.052 },
  { id: 'tom2', name: 'Tom medio', family: 'tom', u: 0.58, v: 0.31, rx: 0.08, ry: 0.058 },
  { id: 'snare', name: 'Rullante', family: 'snare', u: 0.38, v: 0.54, rx: 0.092, ry: 0.068 },
  { id: 'floor', name: 'Timpano', family: 'tom', u: 0.74, v: 0.58, rx: 0.105, ry: 0.076 },
  { id: 'kick', name: 'Cassa', family: 'kick', u: 0.5, v: 0.8, rx: 0.15, ry: 0.115 },
]

export function inPiece(x: number, y: number, piece: { x: number; y: number; rx: number; ry: number }) {
  const nx = (x - piece.x) / Math.max(0.012, piece.rx)
  const ny = (y - piece.y) / Math.max(0.012, piece.ry)
  return nx * nx + ny * ny <= 1
}

/** True when the fingertip enters the drum during this step. */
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
