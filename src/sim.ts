import { KIT_LAYOUT, stickOf, strikesFromAbove, type KitPiece } from './kit'
import { keyAt, makePiano, placePiano, type PianoKey } from './piano'
import { clamp, lengthToHz, midiFromDegree } from './pitch'
import type { HandFrame } from './tracking/hands'
import type { Rect, Settings, VoiceId } from './types'

const FINGERS = [8, 12, 16, 20]

export type Endpoint = { hand: string; landmark: number }

export type Thread = {
  id: number
  pair: string
  a: Endpoint
  b: Endpoint
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  rest: number
  tension: number
  energy: number
  age: number
  voice: VoiceId
  muted: boolean
  solo: boolean
  frozenA: boolean
  frozenB: boolean
  sparkU: number
  sparkLife: number
  sparkDir: number
  pluckSerial: number
  pluckStrength: number
  pluckPos: number
  bow: number
  freq: number
  cents: number
  note: string
  brightness: number
  dismissing: boolean
  key: boolean
  fade: number
  settled: boolean
  arms: string[]
  prevLen: number
  flickArmed: boolean
  placeStill: number
  holdStill: number
  anchored: boolean
  rack: boolean
  degree: number | null
}

const RACK_VOICES = new Set<VoiceId>(['guitar', 'electric'])
const PIN_HOLD = 2
const PIN_SPEED = 0.2

type Pinch = { hold: number; down: boolean }
type SpawnExtra = { degree?: number | null; rack?: boolean; anchored?: boolean; speak?: boolean }
type Candidate = { hand: string; finger: number }
type Sample = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  ax: number
  ay: number
  ok: boolean
}

const EMPTY: Sample = { x: 0, y: 0, z: 0, vx: 0, vy: 0, ax: 0, ay: 0, ok: false }

function dist(ax: number, ay: number, bx: number, by: number, aspect: number) {
  return Math.hypot((ax - bx) * aspect, ay - by)
}

function pairOf(a: Endpoint, b: Endpoint) {
  const sa = `${a.hand}:${a.landmark}`
  const sb = `${b.hand}:${b.landmark}`
  return sa < sb ? `${sa}|${sb}` : `${sb}|${sa}`
}

function segmentCross(
  prev: { x: number; y: number },
  cur: { x: number; y: number },
  t: Thread,
  aspect: number,
): { u: number; near: boolean } | null {
  const ax = t.ax * aspect
  const bx = t.bx * aspect
  const px = prev.x * aspect
  const cx = cur.x * aspect
  const r = { x: cx - px, y: cur.y - prev.y }
  const s = { x: bx - ax, y: t.by - t.ay }
  const denom = r.x * s.y - r.y * s.x
  if (Math.abs(denom) > 1e-6) {
    const qpx = ax - px
    const qpy = t.ay - prev.y
    const alongFinger = (qpx * s.y - qpy * s.x) / denom
    const alongString = (qpx * r.y - qpy * r.x) / denom
    if (alongFinger >= 0 && alongFinger <= 1 && alongString >= 0.02 && alongString <= 0.98) {
      return { u: alongString, near: false }
    }
  }
  const dx = bx - ax
  const dy = t.by - t.ay
  const l2 = dx * dx + dy * dy || 1
  const u = clamp(((cx - ax) * dx + (cur.y - t.ay) * dy) / l2, 0, 1)
  const d = Math.hypot(cx - (ax + dx * u), cur.y - (t.ay + dy * u))
  if (d < 0.02 && u > 0.02 && u < 0.98) {
    const pu = clamp(((px - ax) * dx + (prev.y - t.ay) * dy) / l2, 0, 1)
    const pd = Math.hypot(px - (ax + dx * pu), prev.y - (t.ay + dy * pu))
    if (pd < 0.028) return null
    return { u, near: true }
  }
  return null
}

function stringFrame(t: Thread, aspect: number) {
  const sx = (t.bx - t.ax) * aspect
  const sy = t.by - t.ay
  const len = Math.hypot(sx, sy) || 1
  return { ux: sx / len, uy: sy / len }
}

/** How much of the fingertip move crosses the string, against sliding along it. */
function strokeAxes(
  prev: { x: number; y: number },
  cur: { x: number; y: number },
  t: Thread,
  aspect: number,
) {
  const { ux, uy } = stringFrame(t, aspect)
  const dx = (cur.x - prev.x) * aspect
  const dy = cur.y - prev.y
  return {
    along: Math.abs(dx * ux + dy * uy),
    perp: Math.abs(-uy * dx + ux * dy),
  }
}

function touchOf(voice: VoiceId) {
  if (voice === 'harp') return { speed: 0.26, cross: 0.007, hold: 0.07, gain: 1.05, floor: 0.3 }
  if (voice === 'guitar' || voice === 'electric') return { speed: 0.36, cross: 0.009, hold: 0.08, gain: 1.15, floor: 0.34 }
  if (voice === 'bell') return { speed: 0.7, cross: 0.02, hold: 0.24, gain: 1.55, floor: 0.5 }
  return { speed: 0.42, cross: 0.011, hold: 0.1, gain: 1.3, floor: 0.35 }
}

function inside(x: number, y: number, r: Rect) {
  return x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h
}

export class Instrument {
  threads: Thread[] = []
  kit: KitPiece[] = []
  piano: PianoKey[] = []
  private nextId = 1
  private pinch = new Map<string, Pinch>()
  private tipPrev = new Map<string, { x: number; y: number }>()
  private stickPrev = new Map<string, { x: number; y: number }>()
  private pianoPrev = new Map<string, { x: number; y: number }>()
  private lastHit = new Map<string, number>()
  private time = 0

  step(dt: number, hands: HandFrame[], settings: Settings, aspect: number) {
    this.time += dt
    const stage = settings.voice === 'drums' || settings.voice === 'piano'
    const rose = stage ? [] : this.updatePinches(hands, settings, aspect)
    for (const c of rose) this.onPinch(c, hands, settings, aspect)
    this.updateThreads(dt, hands, settings, aspect)
    if (!stage) this.playWithFingers(dt, hands, aspect)
    if (this.kit.length) {
      this.placeKit(settings)
      this.playKit(dt, hands)
    }
    if (this.piano.length) {
      placePiano(this.piano, settings.calibration, settings.scale, settings.root)
      this.playPiano(dt, hands)
    }
    this.dismissOpenPalms(hands, settings, aspect)
    this.enforceCap(settings.maxThreads)
  }

  spawnKey(settings: Settings, aspect: number) {
    if (settings.voice === 'drums' || settings.voice === 'piano') return
    const n = this.threads.filter((t) => t.key && !t.dismissing).length
    const c = settings.calibration
    const ax = c.x + c.w * 0.33
    const ay = c.y + c.h * (0.64 + (n % 5) * 0.018)
    const bx = c.x + c.w * (0.48 + (n % 7) * 0.04)
    const by = c.y + c.h * (0.3 - (n % 4) * 0.025)
    const a = { hand: 'key', landmark: this.nextId }
    const b = { hand: 'key', landmark: this.nextId + 1000 }
    this.spawn(a, b, [], true, null, settings, aspect, {
      ax, ay, az: 0, bx, by, bz: 0,
    })
  }

  pluckNewest() {
    const t = [...this.threads].reverse().find((th) => !th.dismissing)
    if (!t) return
    this.excite(t, 0.84, 0.38)
  }

  dismissNewest() {
    const t = [...this.threads].reverse().find((th) => !th.dismissing)
    if (t) t.dismissing = true
  }

  dismissAll() {
    for (const t of this.threads) t.dismissing = true
  }

  dismiss(id: number) {
    const t = this.threads.find((th) => th.id === id)
    if (t) t.dismissing = true
  }

  dismissRack() {
    for (const t of this.threads) {
      if (t.rack && !t.dismissing) t.dismissing = true
    }
  }

  /** The kit replaces every string: nothing else keeps ringing. */
  dropThreads() {
    this.threads = []
  }

  layKit(settings: Settings) {
    if (this.kit.length !== KIT_LAYOUT.length) {
      this.kit = KIT_LAYOUT.map((spec) => ({
        id: spec.id,
        name: spec.name,
        family: spec.family,
        x: 0,
        y: 0,
        rx: 0,
        ry: 0,
        energy: 0,
        serial: 0,
        strength: 0,
      }))
    }
    this.placeKit(settings)
  }

  clearKit() {
    this.kit = []
    this.stickPrev.clear()
  }

  layPiano() {
    if (this.piano.length === 0) this.piano = makePiano()
  }

  clearPiano() {
    this.piano = []
    this.pianoPrev.clear()
  }

  layRack(voice: VoiceId, settings: Settings, aspect: number) {
    if (!RACK_VOICES.has(voice)) return
    const count = 6
    const existing = this.threads.filter((t) => t.rack && !t.dismissing)
    if (existing.length === count) {
      existing.sort((a, b) => a.ax - b.ax || (a.degree ?? 0) - (b.degree ?? 0))
      existing.forEach((t, i) => {
        t.voice = voice
        t.degree = i
      })
      return
    }
    for (const t of this.threads) {
      if (t.rack && !t.dismissing) t.dismissing = true
    }
    this.enforceCap(Math.max(0, settings.maxThreads - count))
    const rect = settings.calibration
    for (let i = 0; i < count; i++) {
      const x = rect.x + rect.w * (0.18 + ((i + 0.5) * 0.64) / count)
      const y1 = rect.y + rect.h * 0.14
      const y2 = rect.y + rect.h * 0.86
      const mark = this.nextId
      this.spawn(
        { hand: 'rack', landmark: mark },
        { hand: 'rack', landmark: mark + 8000 },
        [],
        false,
        null,
        { ...settings, voice },
        aspect,
        { ax: x, ay: y1, az: 0, bx: x, by: y2, bz: 0 },
        { degree: i, rack: true, anchored: true, speak: false },
      )
    }
  }

  stretchKey(dx: number, dy: number) {
    const t = [...this.threads].reverse().find((th) => th.key && !th.dismissing)
    if (!t) return
    t.bx = clamp(t.bx + dx, 0.02, 0.98)
    t.by = clamp(t.by + dy, 0.02, 0.98)
  }

  setVoice(id: number, voice: VoiceId) {
    const t = this.threads.find((th) => th.id === id)
    if (t) t.voice = voice
  }

  setMuted(id: number, muted: boolean) {
    const t = this.threads.find((th) => th.id === id)
    if (t) t.muted = muted
  }

  setSolo(id: number, solo: boolean) {
    const t = this.threads.find((th) => th.id === id)
    if (t) t.solo = solo
  }

  private updatePinches(hands: HandFrame[], settings: Settings, aspect: number) {
    const rose: Candidate[] = []
    const seen = new Set<string>()
    for (const hand of hands) {
      if (!hand.present) continue
      const thumb = hand.landmarks[4]
      if (!thumb || thumb.c < 0.6 || !inside(thumb.x, thumb.y, settings.calibration)) continue
      let winner: { finger: number; d: number; key: string; st: Pinch } | null = null
      for (const finger of FINGERS) {
        const tip = hand.landmarks[finger]
        const key = `${hand.id}:${finger}`
        seen.add(key)
        const st = this.pinch.get(key) ?? { hold: 0, down: false }
        if (!tip || tip.c < 0.6 || !inside(tip.x, tip.y, settings.calibration)) {
          st.down = false
          st.hold = 0
          this.pinch.set(key, st)
          continue
        }
        const d = dist(thumb.x, thumb.y, tip.x, tip.y, aspect)
        const enter = settings.pinch
        const exit = settings.pinch * 1.4
        if (st.down) {
          if (d > exit) {
            st.down = false
            st.hold = 0
          }
        } else if (d < enter) {
          st.hold += 1
          if (st.hold >= settings.pinchFrames && (!winner || d < winner.d)) {
            winner = { finger, d, key, st }
          }
        } else {
          st.hold = 0
        }
        this.pinch.set(key, st)
      }
      if (winner) {
        winner.st.down = true
        winner.st.hold = settings.pinchFrames
        rose.push({ hand: hand.id, finger: winner.finger })
        for (const finger of FINGERS) {
          const key = `${hand.id}:${finger}`
          if (key === winner.key) continue
          const st = this.pinch.get(key)
          if (st && !st.down) st.hold = 0
        }
      }
    }
    for (const [key, st] of this.pinch) {
      if (!seen.has(key)) {
        st.down = false
        st.hold = 0
      }
    }
    return rose
  }

  private onPinch(c: Candidate, hands: HandFrame[], settings: Settings, aspect: number) {
    const other = this.otherPinch(c.hand)
    this.createBetween(
      { hand: c.hand, landmark: 4 },
      { hand: c.hand, landmark: c.finger },
      [`${c.hand}:${c.finger}`],
      hands,
      settings,
      aspect,
    )
    if (other) {
      this.createBetween(
        { hand: c.hand, landmark: c.finger },
        { hand: other.hand, landmark: other.finger },
        [`${c.hand}:${c.finger}`, `${other.hand}:${other.finger}`],
        hands,
        settings,
        aspect,
      )
    }
  }

  private otherPinch(handId: string): Candidate | null {
    for (const [key, st] of this.pinch) {
      if (!st.down) continue
      const [hand, finger] = key.split(':')
      if (hand !== handId) return { hand, finger: Number(finger) }
    }
    return null
  }

  private createBetween(
    a: Endpoint,
    b: Endpoint,
    arms: string[],
    hands: HandFrame[],
    settings: Settings,
    aspect: number,
  ) {
    this.spawn(a, b, arms, false, hands, settings, aspect)
  }

  private spawn(
    a: Endpoint,
    b: Endpoint,
    arms: string[],
    key: boolean,
    hands: HandFrame[] | null,
    settings: Settings,
    aspect: number,
    fixed?: { ax: number; ay: number; az: number; bx: number; by: number; bz: number },
    extra?: SpawnExtra,
  ) {
    const pair = pairOf(a, b)
    const existing = this.threads.find((t) => t.pair === pair && !t.dismissing)
    if (existing) {
      if (existing.settled) this.excite(existing, 0.72, 0.4)
      return
    }
    let ax: number, ay: number, az: number, bx: number, by: number, bz: number
    if (fixed) {
      ;({ ax, ay, az, bx, by, bz } = fixed)
    } else {
      const pa = this.sample(a, hands ?? [], settings.calibration)
      const pb = this.sample(b, hands ?? [], settings.calibration)
      if (!pa.ok || !pb.ok) return
      ax = pa.x
      ay = pa.y
      az = pa.z
      bx = pb.x
      by = pb.y
      bz = pb.z
    }
    const len = dist(ax, ay, bx, by, aspect)
    if (len < 0.02) return
    this.enforceCap(Math.max(0, settings.maxThreads - 1))
    const degree = extra?.degree ?? null
    const pitch = degree == null
      ? lengthToHz(len, settings.scale, settings.root)
      : midiFromDegree(degree, settings.scale, settings.root)
    const anchored = extra?.anchored ?? key
    const speak = extra?.speak !== false
    const thread: Thread = {
      id: this.nextId++,
      pair,
      a, b, ax, ay, az, bx, by, bz,
      rest: len,
      tension: 0,
      energy: 0,
      age: 0,
      voice: settings.voice,
      muted: false,
      solo: false,
      frozenA: false,
      frozenB: false,
      sparkU: 0.5,
      sparkLife: 0,
      sparkDir: 1,
      pluckSerial: 0,
      pluckStrength: 0,
      pluckPos: 0.5,
      bow: 0,
      freq: pitch.hz,
      cents: 0,
      note: pitch.note,
      brightness: 0.3,
      dismissing: false,
      key,
      fade: 1,
      settled: key || anchored,
      arms,
      prevLen: len,
      flickArmed: false,
      placeStill: 0,
      holdStill: 0,
      anchored,
      rack: extra?.rack ?? false,
      degree,
    }
    this.threads.push(thread)
    if (!speak) return
    const strength = settings.voice === 'bow' ? 0.16 : settings.voice === 'bell' ? 0.78 : 0.58
    this.excite(thread, strength, 0.5)
  }

  private updateThreads(dt: number, hands: HandFrame[], settings: Settings, aspect: number) {
    for (const t of this.threads) {
      t.age += dt
      let accA = 0
      let accB = 0
      let pa = EMPTY
      let pb = EMPTY
      if (t.anchored || t.key) {
        t.frozenA = false
        t.frozenB = false
      } else {
        pa = this.sample(t.a, hands, settings.calibration)
        pb = this.sample(t.b, hands, settings.calibration)
        if (pa.ok) {
          t.ax = pa.x
          t.ay = pa.y
          t.az = pa.z
          t.frozenA = false
          accA = Math.hypot(pa.ax, pa.ay)
        } else t.frozenA = true
        if (pb.ok) {
          t.bx = pb.x
          t.by = pb.y
          t.bz = pb.z
          t.frozenB = false
          accB = Math.hypot(pb.ax, pb.ay)
        } else t.frozenB = true
        if (
          t.settled &&
          t.voice !== 'bow' &&
          !t.rack &&
          (!this.handPresent(t.a, hands) || !this.handPresent(t.b, hands))
        ) {
          t.anchored = true
          t.frozenA = false
          t.frozenB = false
        } else if (t.voice !== 'bow' && !t.rack && pa.ok && pb.ok) {
          const speedA = Math.hypot(pa.vx * aspect, pa.vy)
          const speedB = Math.hypot(pb.vx * aspect, pb.vy)
          t.holdStill = speedA < PIN_SPEED && speedB < PIN_SPEED ? t.holdStill + dt : 0
          if (t.holdStill >= PIN_HOLD) {
            t.settled = true
            t.anchored = true
            t.frozenA = false
            t.frozenB = false
            const posed = Math.max(0.04, dist(t.ax, t.ay, t.bx, t.by, aspect))
            t.rest = posed
            t.prevLen = posed
            t.tension = 0
          }
        } else {
          t.holdStill = 0
        }
      }

      const len = Math.max(0.001, dist(t.ax, t.ay, t.bx, t.by, aspect))
      const lenVel = (len - t.prevLen) / Math.max(dt, 1e-3)
      t.prevLen = len
      if (!t.settled) {
        t.rest = Math.max(len, 0.04)
        t.tension += (0 - t.tension) * (1 - Math.exp(-dt * 12))
        t.placeStill = Math.abs(lenVel) < 0.15 ? t.placeStill + dt : 0
        if (t.age > 0.22 && t.placeStill > 0.16) t.settled = true
      } else {
        const stretch = Math.max(0, (len - t.rest) / Math.max(0.04, t.rest))
        const target = clamp(stretch / Math.max(0.05, settings.tension), 0, 1.35)
        t.tension += (target - t.tension) * (1 - Math.exp(-dt * 14))
      }
      let bowDraw = 0
      if (t.voice === 'bow' && t.settled && pa.ok && pb.ok) {
        const { ux, uy } = stringFrame(t, aspect)
        const rvx = (pb.vx - pa.vx) * aspect
        const rvy = pb.vy - pa.vy
        const along = rvx * ux + rvy * uy
        const perp = -uy * rvx + ux * rvy
        bowDraw = Math.max(Math.abs(lenVel), Math.hypot(perp, along * 0.35))
      }
      const bowTarget =
        t.settled && t.voice === 'bow' && !t.frozenA && !t.frozenB
          ? clamp(bowDraw / 0.42, 0, 1)
          : 0
      t.bow += (bowTarget - t.bow) * (1 - Math.exp(-dt * 8))

      if (t.settled && !t.key && pa.ok && pb.ok) {
        const ux = (t.bx - t.ax) / len
        const uy = (t.by - t.ay) / len
        const rvx = pb.vx - pa.vx
        const rvy = pb.vy - pa.vy
        const along = Math.abs(rvx * ux + rvy * uy)
        const perp = Math.abs(-uy * rvx + ux * rvy)
        const spike = (accA + accB) * 0.55 + perp * 7 + along * 2.5
        if (spike < settings.flick * 0.55) t.flickArmed = true
        if (t.flickArmed && t.age > 0.15 && spike > settings.flick) {
          t.flickArmed = false
          const pos = accA + accB < 1 ? 0.45 : accB / (accA + accB)
          this.excite(t, clamp(spike / (settings.flick * 2.4), 0.4, 1), pos)
        }
      }

      if (t.voice === 'bow') t.energy = Math.max(t.energy * Math.exp(-dt * 3.2), t.bow)
      else t.energy *= Math.exp(-dt * 1.15)

      if (t.sparkLife > 0.001) {
        const speed = 0.7 + Math.min(1, t.tension) * 1.15
        t.sparkU += t.sparkDir * speed * dt
        t.sparkLife *= Math.exp(-dt * 1.7)
        if (t.sparkU < -0.05 || t.sparkU > 1.05) t.sparkLife = 0
      }

      if (t.dismissing) {
        t.fade = Math.max(0, t.fade - dt * 1.7)
        t.energy *= Math.exp(-dt * 4)
        t.bow = 0
      } else if (t.frozenA && t.frozenB) {
        t.fade = Math.max(0, t.fade - dt * 0.45)
        t.bow = 0
        t.tension *= Math.exp(-dt * 1.4)
      } else {
        t.fade = Math.min(1, t.fade + dt * 3)
      }

      const pitch = t.degree == null
        ? lengthToHz(t.rest, settings.scale, settings.root)
        : midiFromDegree(t.degree, settings.scale, settings.root)
      t.freq = pitch.hz
      t.note = pitch.note
      t.cents = clamp(t.tension, 0, 1) * 700
      t.brightness = clamp(0.2 + clamp(t.tension, 0, 1) * 0.7, 0, 1)
    }

    this.threads = this.threads.filter((t) => {
      if (t.dismissing && t.fade <= 0.02) return false
      if (!t.anchored && !t.rack && t.frozenA && t.frozenB && t.fade <= 0.02 && t.age > 0.8) return false
      return true
    })
  }

  private placeKit(settings: Settings) {
    const rect = settings.calibration
    for (const piece of this.kit) {
      const spec = KIT_LAYOUT.find((item) => item.id === piece.id)
      if (!spec) continue
      piece.x = rect.x + rect.w * spec.u
      piece.y = rect.y + rect.h * spec.v
      piece.rx = Math.max(0.02, rect.w * spec.rx)
      piece.ry = Math.max(0.015, rect.h * spec.ry)
    }
  }

  private playKit(dt: number, hands: HandFrame[]) {
    for (const piece of this.kit) {
      const decay = piece.family === 'cymbal' || piece.family === 'hat' ? 1.5 : 4.2
      piece.energy *= Math.exp(-dt * decay)
    }
    const seen = new Set<string>()
    for (const hand of hands) {
      if (!hand.present) continue
      const stick = stickOf(hand.landmarks)
      if (!stick) continue
      const id = hand.id
      seen.add(id)
      const prev = this.stickPrev.get(id)
      const cur = stick.tip
      if (prev) {
        const travel = Math.hypot(cur.x - prev.x, cur.y - prev.y)
        const speed = travel / Math.max(dt, 1e-3)
        if (speed >= 0.28) {
          for (const piece of this.kit) {
            if (!strikesFromAbove(prev, cur, piece)) continue
            const inward = (cur.x - prev.x) * (piece.x - prev.x) + (cur.y - prev.y) * (piece.y - prev.y)
            if (inward <= 0) continue
            const token = `${piece.id}:${hand.id}`
            if (this.time - (this.lastHit.get(token) ?? -1) < 0.08) continue
            this.lastHit.set(token, this.time)
            const strength = clamp((speed - 0.28) / 1.6, 0.22, 1)
            piece.serial += 1
            piece.strength = strength
            piece.energy = Math.min(1, piece.energy + strength)
          }
        }
      }
      this.stickPrev.set(id, cur)
    }
    for (const id of this.stickPrev.keys()) {
      if (!seen.has(id)) this.stickPrev.delete(id)
    }
  }

  private playPiano(dt: number, hands: HandFrame[]) {
    for (const key of this.piano) key.energy *= Math.exp(-dt * 3.2)
    const seen = new Set<string>()
    for (const hand of hands) {
      if (!hand.present) continue
      for (const tip of FINGERS) {
        const lm = hand.landmarks[tip]
        if (!lm || lm.c < 0.6) continue
        const id = `${hand.id}:${tip}`
        seen.add(id)
        const prev = this.pianoPrev.get(id)
        if (!prev) {
          this.pianoPrev.set(id, { x: lm.x, y: lm.y })
          continue
        }
        const dx = lm.x - prev.x
        const dy = lm.y - prev.y
        const press = dy > 0.0035 && dy >= Math.abs(dx) * 0.4
        const gliss = Math.abs(dx) > 0.008 && Math.abs(dx) > Math.abs(dy) * 0.85
        if (press || gliss) {
          let last = keyAt(prev.x, prev.y, this.piano)?.midi ?? null
          const steps = 6
          for (let i = 1; i <= steps; i++) {
            const t = i / steps
            const x = prev.x + dx * t
            const y = prev.y + dy * t
            const key = keyAt(x, y, this.piano)
            const midi = key?.midi ?? null
            if (key && midi !== last) {
              const token = `p${key.midi}:${hand.id}`
              if (this.time - (this.lastHit.get(token) ?? -1) >= 0.05) {
                this.lastHit.set(token, this.time)
                const speed = Math.hypot(dx, dy) / Math.max(dt, 1e-3)
                key.serial += 1
                key.strength = gliss && !press ? 0.52 : clamp(0.32 + speed / 2.1, 0.32, 1)
                key.energy = 1
              }
            }
            last = midi
          }
        }
        this.pianoPrev.set(id, { x: lm.x, y: lm.y })
      }
    }
    for (const id of this.pianoPrev.keys()) {
      if (!seen.has(id)) this.pianoPrev.delete(id)
    }
  }

  private playWithFingers(dt: number, hands: HandFrame[], aspect: number) {
    const seen = new Set<string>()
    for (const hand of hands) {
      if (!hand.present) continue
      for (const tip of FINGERS) {
        const lm = hand.landmarks[tip]
        if (!lm || lm.c < 0.6) continue
        const id = `${hand.id}:${tip}`
        seen.add(id)
        const prev = this.tipPrev.get(id)
        const cur = { x: lm.x, y: lm.y }
        if (prev) {
          const travel = dist(prev.x, prev.y, cur.x, cur.y, aspect)
          const speed = travel / Math.max(dt, 1e-3)
          for (const t of this.threads) {
            if (!t.anchored || !t.settled || t.dismissing) continue
            const hit = segmentCross(prev, cur, t, aspect)
            if (hit == null) continue
            const { along, perp } = strokeAxes(prev, cur, t, aspect)
            if (perp < along * 0.72) continue
            const touch = touchOf(t.voice)
            if (t.voice === 'bell' && speed < touch.speed) continue
            if (hit.near ? speed < touch.speed : perp < touch.cross) continue
            const token = `${t.id}:${hand.id}`
            if (this.time - (this.lastHit.get(token) ?? -1) < touch.hold) continue
            this.lastHit.set(token, this.time)
            this.excite(t, clamp(speed / touch.gain, touch.floor, 1), hit.u)
          }
        }
        this.tipPrev.set(id, cur)
      }
    }
    for (const id of this.tipPrev.keys()) {
      if (!seen.has(id)) this.tipPrev.delete(id)
    }
    if (this.lastHit.size > 240) {
      for (const [token, at] of this.lastHit) {
        if (this.time - at > 1) this.lastHit.delete(token)
      }
    }
  }

  private dismissOpenPalms(hands: HandFrame[], settings: Settings, aspect: number) {
    for (const hand of hands) {
      if (!hand.present || !hand.open || hand.still < 0.28) continue
      if (!inside(hand.palmX, hand.palmY, settings.calibration)) continue
      for (const t of this.threads) {
        if (t.rack || t.dismissing || !t.settled || t.age < 0.45) continue
        if (t.a.hand === hand.id || t.b.hand === hand.id) continue
        const mx = (t.ax + t.bx) / 2
        const my = (t.ay + t.by) / 2
        if (dist(mx, my, hand.palmX, hand.palmY, aspect) < 0.13) t.dismissing = true
      }
    }
  }

  private enforceCap(max: number) {
    const limit = Math.max(0, max)
    while (this.threads.length > limit) {
      let worst = -1
      let worstScore = Infinity
      this.threads.forEach((t, i) => {
        if (t.rack) return
        const score = (t.dismissing ? -2 : 0) + (t.settled ? 0 : 3) + t.energy * 1.6 - t.age * 0.06
        if (score < worstScore) {
          worstScore = score
          worst = i
        }
      })
      if (worst < 0) break
      this.threads.splice(worst, 1)
    }
  }

  private handPresent(ep: Endpoint, hands: HandFrame[]) {
    return hands.some((h) => h.id === ep.hand && h.present)
  }

  private sample(ep: Endpoint, hands: HandFrame[], rect: Rect): Sample {
    const hand = hands.find((h) => h.id === ep.hand)
    if (!hand) return EMPTY
    const lm = hand.landmarks[ep.landmark]
    const vel = hand.vel[ep.landmark]
    const acc = hand.acc[ep.landmark]
    if (!lm || !vel || !acc) return EMPTY
    const ok = hand.present && lm.c >= 0.6 && inside(lm.x, lm.y, rect)
    return { x: lm.x, y: lm.y, z: lm.z, vx: vel.x, vy: vel.y, ax: acc.x, ay: acc.y, ok }
  }

  private excite(t: Thread, strength: number, pos: number) {
    t.pluckSerial += 1
    t.pluckStrength = strength
    t.pluckPos = clamp(pos, 0.05, 0.95)
    t.sparkU = t.pluckPos
    t.sparkDir = t.pluckPos < 0.5 ? 1 : -1
    t.sparkLife = 1
    t.energy = Math.min(1, t.energy + strength)
  }
}
