export type VoiceId = 'string' | 'harp' | 'bow' | 'bell' | 'guitar' | 'electric' | 'drums' | 'piano'

export type ScaleId = 'pentatonic' | 'major' | 'minor' | 'chromatic'

export type PaletteId = 'filament' | 'ice' | 'ember'

export type Rect = { x: number; y: number; w: number; h: number }

export type Settings = {
  mode: 'stage' | 'studio'
  chrome: boolean
  voice: VoiceId
  pinch: number
  pinchFrames: number
  tension: number
  flick: number
  maxThreads: number
  gain: number
  space: number
  scale: ScaleId
  root: number
  palette: PaletteId
  mirror: boolean
  showSkeleton: boolean
  showWebcam: boolean
  calibrating: boolean
  calibration: Rect
}

export type Preset = {
  name: string
  builtin?: boolean
  voice: VoiceId
  pinch: number
  pinchFrames: number
  tension: number
  flick: number
  maxThreads: number
  gain: number
  space: number
  scale: ScaleId
  root: number
  palette: PaletteId
  mirror: boolean
  calibration: Rect
}

export type ThreadView = {
  id: number
  note: string
  voice: VoiceId
  energy: number
  tension: number
  muted: boolean
  solo: boolean
  frozen: boolean
  key: boolean
}

export const VOICES: { id: VoiceId; name: string; line: string }[] = [
  { id: 'string', name: 'Corda', line: 'Pizzicato lungo. Il filo tiene la nota.' },
  { id: 'harp', name: 'Arpa', line: 'Attacco chiaro, respiro corto.' },
  { id: 'bow', name: 'Arco', line: 'Suona solo mentre tendi.' },
  { id: 'bell', name: 'Campana', line: 'Un colpo, poi la risonanza.' },
  { id: 'guitar', name: 'Chitarra', line: 'Sei corde ferme. Un dito le pizzica.' },
  { id: 'electric', name: 'Elettrica', line: 'Le stesse corde, più lunghe e graffianti.' },
  { id: 'drums', name: 'Batteria', line: 'Il drum-set in scena. Le dita sono le bacchette.' },
  { id: 'piano', name: 'Piano', line: 'Due ottave di vetro. Le dita restano visibili.' },
]

export const SCALES: { id: ScaleId; name: string }[] = [
  { id: 'pentatonic', name: 'Pentatonica' },
  { id: 'major', name: 'Maggiore' },
  { id: 'minor', name: 'Minore' },
  { id: 'chromatic', name: 'Cromatica' },
]

export const ROOTS = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si']

export const PALETTES: { id: PaletteId; name: string }[] = [
  { id: 'filament', name: 'Filamento' },
  { id: 'ice', name: 'Ghiaccio' },
  { id: 'ember', name: 'Brace' },
]

export const DEFAULT_SETTINGS: Settings = {
  mode: 'stage',
  chrome: true,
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
  showSkeleton: false,
  showWebcam: true,
  calibrating: false,
  calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
}

export function voiceName(id: VoiceId) {
  return VOICES.find((v) => v.id === id)?.name ?? id
}
