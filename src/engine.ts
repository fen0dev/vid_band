import { AudioEngine } from './audio/engine'
import { piece } from './compose'
import type { KitPiece } from './kit'
import type { PianoKey } from './piano'
import { Instrument, type Thread } from './sim'
import { useStore } from './store'
import { HandTracker, type HandFrame } from './tracking/hands'
import type { ThreadView, VoiceId } from './types'

export const instrument = new Instrument()
export const tracker = new HandTracker()
const audio = new AudioEngine()

export const live = {
  video: null as HTMLVideoElement | null,
  hands: [] as HandFrame[],
  threads: [] as Thread[],
  kit: [] as KitPiece[],
  piano: [] as PianoKey[],
  aspect: 1,
  energy: 0,
  fps: 0,
  level: 0,
  cameraError: '',
  trackerError: '',
}

let loop = 0
let last = 0
let fpsStamp = 0
let frames = 0
let uiStamp = 0
let mirror = true
let running = false

const VOICE_KEYS: Record<string, VoiceId> = {
  '1': 'string',
  '2': 'harp',
  '3': 'bow',
  '4': 'bell',
  '5': 'guitar',
  '6': 'electric',
  '7': 'drums',
  '8': 'piano',
}

const RACK: VoiceId[] = ['guitar', 'electric']
let voiced: VoiceId = 'string'

function applyVoice(voice: VoiceId) {
  const settings = useStore.getState()
  if (voice === 'drums') {
    instrument.dropThreads()
    instrument.clearPiano()
    instrument.layKit(settings)
    return
  }
  if (voice === 'piano') {
    instrument.dropThreads()
    instrument.clearKit()
    instrument.layPiano()
    return
  }
  instrument.clearKit()
  instrument.clearPiano()
  if (RACK.includes(voice)) instrument.layRack(voice, settings, live.aspect)
}

export function selectVoice(voice: VoiceId) {
  useStore.getState().setVoice(voice)
  applyVoice(voice)
  publish()
}

export async function start() {
  if (running) return
  running = true
  try {
    await audio.start()
  } catch (error) {
    audio.error = error instanceof Error ? error.message : 'Audio non disponibile'
  }
  try {
    live.video = await openCamera()
  } catch (error) {
    live.cameraError = error instanceof Error ? error.message : 'Camera negata'
  }
  try {
    await tracker.init()
  } catch (error) {
    live.trackerError = error instanceof Error ? error.message : 'Tracking non disponibile'
  }
  mirror = useStore.getState().mirror
  window.addEventListener('keydown', onKey)
  last = performance.now()
  fpsStamp = last
  uiStamp = last
  loop = requestAnimationFrame(frame)
  useStore.setState({ started: true })
  publish()
}

function frame(now: number) {
  const dt = Math.max(0.001, Math.min(0.05, (now - last) / 1000))
  last = now
  frames += 1
  if (now - fpsStamp > 500) {
    live.fps = Math.round((frames * 1000) / (now - fpsStamp))
    frames = 0
    fpsStamp = now
  }
  const settings = useStore.getState()
  if (settings.mirror !== mirror) {
    mirror = settings.mirror
    tracker.reset()
  }
  const aspect = window.innerWidth / Math.max(1, window.innerHeight)
  live.aspect = aspect
  live.hands = tracker.ready && live.video ? tracker.detect(live.video, now, dt, settings.mirror) : []
  if (settings.voice !== voiced) {
    voiced = settings.voice
    applyVoice(settings.voice)
  }
  const clock = piece.advance(now, (downbeat) => audio.click(downbeat))
  const chord = piece.chordPc(settings.root, now)
  const played = chord == null ? settings : { ...settings, root: chord }
  instrument.step(dt, live.hands, played, aspect)
  audio.perform(piece.due(clock.from, clock.to, settings.root, settings.scale))
  piece.capture(instrument.threads, instrument.kit, instrument.piano, now, settings.root, chord)
  live.threads = instrument.threads
  live.kit = instrument.kit
  live.piano = instrument.piano
  let energy = 0
  for (const t of live.threads) energy += t.energy
  live.energy = energy / Math.max(1, live.threads.length)
  audio.sync(live.threads, instrument.kit, instrument.piano, played)
  live.level = audio.level()
  if (now - uiStamp > 120) {
    uiStamp = now
    publish()
  }
  loop = requestAnimationFrame(frame)
}

export function publish() {
  useStore.setState({
    threads: instrument.threads.filter((t) => !t.dismissing).map(toView),
    kit: instrument.kit.map((piece) => ({ id: piece.id, name: piece.name, energy: piece.energy })),
    fps: live.fps,
    hands: live.hands.filter((h) => h.present).length,
    level: live.level,
    cameraError: live.cameraError,
    trackerError: live.trackerError,
    audioError: audio.error,
    trackerReady: tracker.ready,
    transport: piece.view(performance.now(), useStore.getState().root),
  })
}

function toView(t: Thread): ThreadView {
  return {
    id: t.id,
    note: t.note,
    voice: t.voice,
    energy: t.energy,
    tension: t.tension,
    muted: t.muted,
    solo: t.solo,
    frozen: t.frozenA || t.frozenB,
    key: t.key,
  }
}

function onKey(event: KeyboardEvent) {
  const tag = (event.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  const settings = useStore.getState()
  const key = event.key.toLowerCase()
  const voice = VOICE_KEYS[key]
  if (voice) {
    useStore.getState().setVoice(voice)
    applyVoice(voice)
    publish()
    return
  }
  if (key === 'n') {
    if (settings.voice === 'drums' || settings.voice === 'piano') return
    instrument.spawnKey(settings, live.aspect)
    publish()
    return
  }
  if (key === 'p') {
    if (settings.voice === 'drums' || settings.voice === 'piano') return
    instrument.pluckNewest()
    publish()
    return
  }
  if (key === 'x') {
    if (event.shiftKey) instrument.dismissAll()
    else instrument.dismissNewest()
    publish()
    return
  }
  if (key === 'h') {
    useStore.getState().patch({
      mode: settings.mode === 'stage' ? 'studio' : 'stage',
      chrome: true,
      calibrating: false,
    })
    return
  }
  if (key === 'f') {
    useStore.getState().patch({ chrome: !settings.chrome })
    return
  }
  if (key === 'b') {
    useStore.getState().patch({ showSkeleton: !settings.showSkeleton })
    return
  }
  if (key === 'r') {
    piece.toggleRecord(performance.now())
    publish()
    return
  }
  if (key === 't') {
    piece.tap(performance.now())
    publish()
    return
  }
  if (key === 'c') {
    piece.toggleClick()
    publish()
    return
  }
  if (key === 'g') {
    piece.toggleQuantize()
    publish()
    return
  }
  if (key === 'y') {
    piece.toggleHarmony()
    publish()
    return
  }
  if (key === 'l' && event.shiftKey) {
    piece.clear()
    publish()
    return
  }
  const step = 0.016
  if (event.key === 'ArrowLeft') instrument.stretchKey(-step, 0)
  else if (event.key === 'ArrowRight') instrument.stretchKey(step, 0)
  else if (event.key === 'ArrowUp') instrument.stretchKey(0, -step)
  else if (event.key === 'ArrowDown') instrument.stretchKey(0, step)
  else return
  event.preventDefault()
}

async function openCamera() {
  const video = document.createElement('video')
  video.playsInline = true
  video.muted = true
  video.autoplay = true
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  })
  video.srcObject = stream
  await video.play()
  return video
}

export function stopLoop() {
  if (loop) cancelAnimationFrame(loop)
  window.removeEventListener('keydown', onKey)
}
