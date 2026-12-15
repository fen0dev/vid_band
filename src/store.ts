import { piece } from './compose'
import { create } from 'zustand'
import {
  DEFAULT_SETTINGS,
  type PaletteId,
  type Preset,
  type ScaleId,
  type Settings,
  type ThreadView,
  type VoiceId,
} from './types'

const STORAGE = 'fili-luminosi-presets'

export const BUILTIN: Preset[] = [
  {
    name: 'Notte',
    builtin: true,
    voice: 'string',
    pinch: 0.055,
    pinchFrames: 4,
    tension: 0.38,
    flick: 10,
    maxThreads: 28,
    gain: 0.82,
    space: 0.34,
    scale: 'pentatonic',
    root: 2,
    palette: 'filament',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
  {
    name: 'Arpa chiara',
    builtin: true,
    voice: 'harp',
    pinch: 0.05,
    pinchFrames: 3,
    tension: 0.32,
    flick: 8,
    maxThreads: 24,
    gain: 0.78,
    space: 0.46,
    scale: 'major',
    root: 0,
    palette: 'ice',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
  {
    name: 'Archi',
    builtin: true,
    voice: 'bow',
    pinch: 0.06,
    pinchFrames: 5,
    tension: 0.5,
    flick: 14,
    maxThreads: 16,
    gain: 0.74,
    space: 0.5,
    scale: 'minor',
    root: 9,
    palette: 'filament',
    mirror: true,
    calibration: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
  },
  {
    name: 'Chitarra',
    builtin: true,
    voice: 'guitar',
    pinch: 0.055,
    pinchFrames: 4,
    tension: 0.38,
    flick: 10,
    maxThreads: 28,
    gain: 0.8,
    space: 0.28,
    scale: 'pentatonic',
    root: 2,
    palette: 'filament',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
  {
    name: 'Elettrica',
    builtin: true,
    voice: 'electric',
    pinch: 0.055,
    pinchFrames: 4,
    tension: 0.34,
    flick: 8,
    maxThreads: 28,
    gain: 0.72,
    space: 0.22,
    scale: 'minor',
    root: 4,
    palette: 'ember',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
  {
    name: 'Pianoforte',
    builtin: true,
    voice: 'piano',
    pinch: 0.055,
    pinchFrames: 4,
    tension: 0.36,
    flick: 8,
    maxThreads: 16,
    gain: 0.78,
    space: 0.36,
    scale: 'major',
    root: 0,
    palette: 'filament',
    mirror: true,
    calibration: { x: 0.06, y: 0.08, w: 0.88, h: 0.84 },
  },
  {
    name: 'Batteria',
    builtin: true,
    voice: 'drums',
    pinch: 0.06,
    pinchFrames: 3,
    tension: 0.4,
    flick: 8,
    maxThreads: 16,
    gain: 0.84,
    space: 0.18,
    scale: 'pentatonic',
    root: 9,
    palette: 'ice',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
  {
    name: 'Campane',
    builtin: true,
    voice: 'bell',
    pinch: 0.055,
    pinchFrames: 4,
    tension: 0.42,
    flick: 9,
    maxThreads: 20,
    gain: 0.8,
    space: 0.55,
    scale: 'pentatonic',
    root: 4,
    palette: 'ember',
    mirror: true,
    calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
  },
]

type State = Settings & {
  started: boolean
  threads: ThreadView[]
  kit: { id: string; name: string; energy: number }[]
  transport: ReturnType<typeof piece.view>
  fps: number
  hands: number
  level: number
  cameraError: string
  trackerError: string
  audioError: string
  trackerReady: boolean
  presets: Preset[]
  patch: (partial: Partial<Settings>) => void
  setVoice: (voice: VoiceId) => void
  setScale: (scale: ScaleId) => void
  setRoot: (root: number) => void
  setPalette: (palette: PaletteId) => void
  applyPreset: (preset: Preset) => void
  savePreset: (name: string) => void
  deletePreset: (name: string) => void
}

function loadUser(): Preset[] {
  try {
    const raw = localStorage.getItem(STORAGE)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Preset[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((p) => p && typeof p.name === 'string').map((p) => (
      (p.voice as string) === 'stick' ? { ...p, voice: 'drums' as const } : p
    ))
  } catch {
    return []
  }
}

function persist(presets: Preset[]) {
  const user = presets.filter((p) => !p.builtin)
  localStorage.setItem(STORAGE, JSON.stringify(user))
}

export function presetFrom(name: string, settings: Settings, builtin = false): Preset {
  return {
    name,
    builtin,
    voice: settings.voice,
    pinch: settings.pinch,
    pinchFrames: settings.pinchFrames,
    tension: settings.tension,
    flick: settings.flick,
    maxThreads: settings.maxThreads,
    gain: settings.gain,
    space: settings.space,
    scale: settings.scale,
    root: settings.root,
    palette: settings.palette,
    mirror: settings.mirror,
    calibration: { ...settings.calibration },
  }
}

export function isPreset(value: unknown): value is Preset {
  if (!value || typeof value !== 'object') return false
  const p = value as Preset
  return typeof p.name === 'string' && typeof p.voice === 'string' && typeof p.pinch === 'number' && !!p.calibration
}

export const useStore = create<State>((set, get) => ({
  ...DEFAULT_SETTINGS,
  started: false,
  threads: [],
  kit: [],
  transport: piece.view(0, DEFAULT_SETTINGS.root),
  fps: 0,
  hands: 0,
  level: 0,
  cameraError: '',
  trackerError: '',
  audioError: '',
  trackerReady: false,
  presets: [...BUILTIN, ...loadUser()],
  patch: (partial) => set(partial),
  setVoice: (voice) => set({ voice }),
  setScale: (scale) => set({ scale }),
  setRoot: (root) => set({ root }),
  setPalette: (palette) => set({ palette }),
  applyPreset: (preset) =>
    set({
      voice: preset.voice,
      pinch: preset.pinch,
      pinchFrames: preset.pinchFrames,
      tension: preset.tension,
      flick: preset.flick,
      maxThreads: preset.maxThreads,
      gain: preset.gain,
      space: preset.space,
      scale: preset.scale,
      root: preset.root,
      palette: preset.palette,
      mirror: preset.mirror,
      calibration: { ...preset.calibration },
    }),
  savePreset: (name) => {
    const trimmed = name.trim().slice(0, 32)
    if (!trimmed) return
    const next = presetFrom(trimmed, get())
    const presets = [...get().presets.filter((p) => p.builtin || p.name !== trimmed), next]
    persist(presets)
    set({ presets })
  },
  deletePreset: (name) => {
    const presets = get().presets.filter((p) => p.builtin || p.name !== name)
    persist(presets)
    set({ presets })
  },
}))
