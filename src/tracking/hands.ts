import { FilesetResolver, HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'
import { OneEuro } from './oneEuro'

export type LM = { x: number; y: number; z: number; c: number }

export type HandFrame = {
  id: string
  present: boolean
  confidence: number
  landmarks: LM[]
  vel: { x: number; y: number }[]
  acc: { x: number; y: number }[]
  palmX: number
  palmY: number
  palmSpeed: number
  open: boolean
  still: number
}

const TIP_SET = new Set([4, 8, 12, 16, 20])

type Slot = {
  id: string
  filters: OneEuro[]
  landmarks: LM[]
  vel: { x: number; y: number }[]
  acc: { x: number; y: number }[]
  prevX: number[]
  prevY: number[]
  prevVx: number[]
  prevVy: number[]
  palmX: number
  palmY: number
  palmSpeed: number
  still: number
  missing: number
  seen: boolean
  confidence: number
}

function makeSlot(id: string): Slot {
  const filters: OneEuro[] = []
  for (let i = 0; i < 21 * 3; i++) filters.push(new OneEuro(1.6, 0.045, 1))
  return {
    id,
    filters,
    landmarks: [],
    vel: [],
    acc: [],
    prevX: Array(21).fill(0),
    prevY: Array(21).fill(0),
    prevVx: Array(21).fill(0),
    prevVy: Array(21).fill(0),
    palmX: 0.5,
    palmY: 0.5,
    palmSpeed: 0,
    still: 0,
    missing: 10,
    seen: false,
    confidence: 0,
  }
}

type RawHand = {
  landmarks: NormalizedLandmark[]
  score: number
  palmX: number
  palmY: number
}

export class HandTracker {
  private landmarker: HandLandmarker | null = null
  private slots: Slot[] = [makeSlot('h0'), makeSlot('h1')]
  ready = false
  error = ''
  private lastStamp = -1

  async init() {
    const vision = await FilesetResolver.forVisionTasks('/mediapipe')
    const base = {
      modelAssetPath: '/models/hand_landmarker.task',
    }
    const options = {
      runningMode: 'VIDEO' as const,
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    }
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...base, delegate: 'GPU' },
        ...options,
      })
    } catch {
      this.landmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: { ...base, delegate: 'CPU' },
        ...options,
      })
    }
    this.ready = true
  }

  reset() {
    this.slots = [makeSlot('h0'), makeSlot('h1')]
  }

  close() {
    this.landmarker?.close()
    this.landmarker = null
    this.ready = false
  }

  detect(video: HTMLVideoElement, timeMs: number, dt: number, mirror: boolean): HandFrame[] {
    if (!this.landmarker || video.readyState < 2) return this.frames()
    let stamp = timeMs
    if (stamp <= this.lastStamp) stamp = this.lastStamp + 1
    this.lastStamp = stamp
    let result
    try {
      result = this.landmarker.detectForVideo(video, stamp)
    } catch {
      return this.frames()
    }
    const raw: RawHand[] = []
    const landmarks = result.landmarks ?? []
    const hands = result.handedness ?? result.handednesses ?? []
    for (let i = 0; i < landmarks.length; i++) {
      const lms = landmarks[i]
      if (!lms || lms.length < 21) continue
      const score = hands[i]?.[0]?.score ?? 0
      if (score < 0.6) continue
      const palm = palmOf(lms, mirror)
      raw.push({ landmarks: lms, score, palmX: palm.x, palmY: palm.y })
    }
    this.assign(raw, timeMs / 1000, dt, mirror)
    return this.frames()
  }

  private assign(raw: RawHand[], t: number, dt: number, mirror: boolean) {
    const used = new Set<number>()
    const written = new Set<Slot>()
    for (const slot of this.slots) {
      if (!slot.seen) continue
      let best = -1
      let bestD = 0.42
      raw.forEach((hand, i) => {
        if (used.has(i)) return
        const d = Math.hypot(hand.palmX - slot.palmX, hand.palmY - slot.palmY)
        if (d < bestD) {
          bestD = d
          best = i
        }
      })
      if (best >= 0) {
        used.add(best)
        written.add(slot)
        this.writeSlot(slot, raw[best], t, dt, mirror)
      }
    }
    for (const slot of this.slots) {
      if (!written.has(slot) && slot.seen) slot.missing += dt
    }
    raw.forEach((hand, i) => {
      if (used.has(i)) return
      const slot = this.slots
        .filter((s) => !written.has(s))
        .sort((a, b) => b.missing - a.missing)[0]
      if (!slot) return
      used.add(i)
      written.add(slot)
      this.writeSlot(slot, hand, t, dt, mirror)
    })
  }

  private writeSlot(slot: Slot, hand: RawHand, t: number, dt: number, mirror: boolean) {
    if (slot.missing > 0.25) {
      for (const f of slot.filters) f.reset()
      slot.seen = false
      slot.acc = []
      slot.still = 0
      slot.palmSpeed = 0
      slot.prevVx.fill(0)
      slot.prevVy.fill(0)
    }
    const safeDt = Math.max(1e-3, dt)
    const landmarks: LM[] = []
    const vel: { x: number; y: number }[] = []
    const acc: { x: number; y: number }[] = []
    for (let i = 0; i < 21; i++) {
      const src = hand.landmarks[i]
      let x = src.x
      if (mirror) x = 1 - x
      const y = src.y
      const z = src.z
      const fx = slot.filters[i * 3].filter(x, t)
      const fy = slot.filters[i * 3 + 1].filter(y, t)
      const fz = slot.filters[i * 3 + 2].filter(z, t)
      const presence = src.presence
      const occluded = presence !== undefined && presence > 0 && presence < 0.6 && TIP_SET.has(i)
      const c = occluded ? presence : hand.score
      if (!slot.seen) {
        slot.prevX[i] = fx
        slot.prevY[i] = fy
      }
      const vx = (fx - slot.prevX[i]) / safeDt
      const vy = (fy - slot.prevY[i]) / safeDt
      const ax = (vx - slot.prevVx[i]) / safeDt
      const ay = (vy - slot.prevVy[i]) / safeDt
      const smVx = slot.prevVx[i] * 0.45 + vx * 0.55
      const smVy = slot.prevVy[i] * 0.45 + vy * 0.55
      const smAx = slot.acc[i] ? slot.acc[i].x * 0.4 + ax * 0.6 : ax
      const smAy = slot.acc[i] ? slot.acc[i].y * 0.4 + ay * 0.6 : ay
      slot.prevX[i] = fx
      slot.prevY[i] = fy
      slot.prevVx[i] = smVx
      slot.prevVy[i] = smVy
      landmarks.push({ x: fx, y: fy, z: fz, c })
      vel.push({ x: smVx, y: smVy })
      acc.push({ x: smAx, y: smAy })
    }
    const palm = palmOf(landmarks, false)
    const instSpeed = Math.hypot((palm.x - slot.palmX) / safeDt, (palm.y - slot.palmY) / safeDt)
    const palmSpeed = slot.seen ? slot.palmSpeed * 0.55 + instSpeed * 0.45 : 0
    const open = handIsOpen(landmarks)
    const still = open && palmSpeed < 0.22 ? slot.still + dt : 0
    slot.landmarks = landmarks
    slot.vel = vel
    slot.acc = acc
    slot.palmX = palm.x
    slot.palmY = palm.y
    slot.palmSpeed = palmSpeed
    slot.still = still
    slot.missing = 0
    slot.seen = true
    slot.confidence = hand.score
  }

  private frames(): HandFrame[] {
    const out: HandFrame[] = []
    for (const slot of this.slots) {
      if (!slot.seen || slot.missing > 0.45) continue
      const present = slot.missing < 0.1 && slot.confidence >= 0.6
      out.push({
        id: slot.id,
        present,
        confidence: present ? slot.confidence : 0,
        landmarks: slot.landmarks,
        vel: slot.vel,
        acc: slot.acc,
        palmX: slot.palmX,
        palmY: slot.palmY,
        palmSpeed: slot.palmSpeed,
        open: present && handIsOpen(slot.landmarks),
        still: present ? slot.still : 0,
      })
    }
    return out
  }
}

function palmOf(lms: { x: number; y: number }[], mirror: boolean) {
  const ids = [0, 5, 9, 13, 17]
  let x = 0
  let y = 0
  for (const id of ids) {
    x += mirror ? 1 - lms[id].x : lms[id].x
    y += lms[id].y
  }
  return { x: x / ids.length, y: y / ids.length }
}

export function handIsOpen(lms: { x: number; y: number }[]) {
  if (lms.length < 21) return false
  const wrist = lms[0]
  const tips = [8, 12, 16, 20]
  const pips = [6, 10, 14, 18]
  let extended = 0
  for (let i = 0; i < 4; i++) {
    const tipD = Math.hypot(lms[tips[i]].x - wrist.x, lms[tips[i]].y - wrist.y)
    const pipD = Math.hypot(lms[pips[i]].x - wrist.x, lms[pips[i]].y - wrist.y)
    if (tipD > pipD * 1.12) extended++
  }
  return extended >= 4
}

export const HAND_LINKS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [0, 9], [9, 10], [10, 11], [11, 12],
  [0, 13], [13, 14], [14, 15], [15, 16],
  [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
]
