import { useState } from 'react'
import { CADENCES, piece, type CadenceId } from '../compose'
import { instrument, publish, selectVoice, start } from '../engine'
import { isPreset, presetFrom, useStore } from '../store'
import {
  PALETTES,
  ROOTS,
  SCALES,
  VOICES,
  voiceName,
  type PaletteId,
  type Rect,
  type ScaleId,
  type VoiceId,
} from '../types'

export function Gate() {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className="gate">
      <p className="eyebrow">Strumento a mani</p>
      <h1>Fili</h1>
      <p className="lede">
        Fili luminosi sospesi davanti a te. Li tendi, li pizzichi, li lasci accumulare.
        Corda, chitarra, batteria: una sola aria.
      </p>
      <button
        className="enter"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          setFailed(false)
          void start().catch(() => {
            setBusy(false)
            setFailed(true)
          })
        }}
      >
        {busy ? 'Apro il palco…' : 'Entra nel palco'}
      </button>
      {failed && <p className="fail">Non sono riuscito ad aprire il palco. Riprova.</p>}
      <p className="hint">N crea · P pizzica · X scioglie · 1–4 voci · 5 chitarra · 6 elettrica · 7 batteria · 8 piano · H studio</p>
    </div>
  )
}

export function Hud() {
  const chrome = useStore((s) => s.chrome)
  const mode = useStore((s) => s.mode)
  const patch = useStore((s) => s.patch)
  if (!chrome) {
    return (
      <button className="reveal" onClick={() => patch({ chrome: true })}>
        Mostra
      </button>
    )
  }
  return (
    <>
      <Status />
      <KitNote />
      {mode === 'stage' && <Transport floating />}
      <CalFrame />
      {mode === 'studio' ? <Studio /> : <StageBar />}
    </>
  )
}

function Status() {
  const mode = useStore((s) => s.mode)
  const cameraError = useStore((s) => s.cameraError)
  const trackerError = useStore((s) => s.trackerError)
  const audioError = useStore((s) => s.audioError)
  const trackerReady = useStore((s) => s.trackerReady)
  let text = ''
  if (cameraError && audioError) text = 'Senza camera e senza audio. N crea, X scioglie: i fili restano visivi.'
  else if (cameraError) text = 'Senza camera. N crea, P pizzica, X scioglie, le frecce tendono.'
  else if (audioError) text = 'L’audio non è partito. Le immagini restano.'
  else if (trackerError) text = 'Il tracking non è partito. Puoi suonare dalla tastiera.'
  else if (!trackerReady) text = 'Preparo le mani…'
  if (!text || mode === 'studio') return null
  return <p className="status">{text}</p>
}

function KitNote() {
  const voice = useStore((s) => s.voice)
  const mode = useStore((s) => s.mode)
  if (mode !== 'stage') return null
  if (voice === 'drums') {
    return (
      <p className="kit-note">
        Crash e charleston a sinistra, cassa davanti, ride e timpano a destra. Le dita sono le bacchette.
      </p>
    )
  }
  if (voice === 'piano') {
    return (
      <p className="kit-note">
        Due ottave, da Do4 a Do6. I tasti della scala sono chiari, la tonica è oro. Le dita suonano.
      </p>
    )
  }
  return null
}

function Transport({ floating = false }: { floating?: boolean }) {
  const transport = useStore((s) => s.transport)
  const now = () => {
    piece.view(performance.now(), useStore.getState().root)
    publish()
  }
  const recClass = transport.recording ? 'hot' : transport.armed ? 'wait' : ''
  const recLabel = transport.recording ? 'Registra' : transport.armed ? 'Al battere' : 'Giro'
  return (
    <div className={floating ? 'transport floating' : 'transport'}>
      <em>
        {transport.bpm} · {transport.bar}.{transport.beat} · {transport.chord}
        {transport.count > 0 ? ` · ${transport.count}` : ''}
      </em>
      <button className={recClass} onClick={() => { piece.toggleRecord(performance.now()); now() }}>{recLabel}</button>
      <button className={transport.click ? 'on' : ''} onClick={() => { piece.toggleClick(); now() }}>Click</button>
      <button className={transport.quantize ? 'on' : ''} onClick={() => { piece.toggleQuantize(); now() }}>Griglia</button>
      <button className={transport.harmony ? 'on' : ''} onClick={() => { piece.toggleHarmony(); now() }}>Armonia</button>
      <button onClick={() => { piece.tap(performance.now()); now() }}>Tempo</button>
      <button onClick={() => { piece.clear(); now() }} disabled={transport.count === 0}>Pulisci</button>
      <select
        aria-label="Cadenza"
        value={transport.cadenceId}
        onChange={(event) => {
          piece.setCadence(event.target.value as CadenceId)
          now()
        }}
      >
        {CADENCES.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
    </div>
  )
}

function StageBar() {
  const voice = useStore((s) => s.voice)
  const fps = useStore((s) => s.fps)
  const hands = useStore((s) => s.hands)
  const level = useStore((s) => s.level)
  const patch = useStore((s) => s.patch)
  const handsLabel = hands === 0 ? 'Nessuna mano' : hands === 1 ? '1 mano' : '2 mani'
  return (
    <footer className="stage-bar">
      <div className="brand">Fili</div>
      <div className="voice-row" role="radiogroup" aria-label="Voce">
        {VOICES.map((item, index) => (
          <button
            key={item.id}
            role="radio"
            aria-checked={voice === item.id}
            className={voice === item.id ? 'on' : ''}
            onClick={() => selectVoice(item.id)}
          >
            <small>{index + 1}</small>
            {item.name}
          </button>
        ))}
      </div>
      <div className="meter" aria-hidden>
        <span style={{ transform: `scaleX(${Math.min(1, level * 4.5)})` }} />
      </div>
      <div className="meta">
        <span>{handsLabel}</span>
        <span>{fps} fps</span>
        <button onClick={() => patch({ mode: 'studio' })}>Studio</button>
      </div>
    </footer>
  )
}

function Studio() {
  const patch = useStore((s) => s.patch)
  const voice = useStore((s) => s.voice)
  const threads = useStore((s) => s.threads)
  const kit = useStore((s) => s.kit)
  return (
    <div className="studio">
      <header className="topbar">
        <strong>Fili</strong>
        <span>Studio</span>
        <button onClick={() => patch({ mode: 'stage', calibrating: false })}>Palco</button>
        <button onClick={() => patch({ chrome: false, calibrating: false })}>Nascondi</button>
      </header>
      <div className="preset-bar">
        <Presets />
      </div>
      <aside className="dock left">
        <p className="eyebrow">Voci</p>
        <div className="voices">
          {VOICES.map((item) => (
            <button
              key={item.id}
              className={voice === item.id ? 'voice-card active' : 'voice-card'}
              onClick={() => selectVoice(item.id)}
            >
              <span className="voice-name">{item.name}</span>
              <span className="voice-line">{item.line}</span>
            </button>
          ))}
        </div>
      </aside>
      <aside className="dock right">
        <div className="row-head">
          <p className="eyebrow">Fili vivi</p>
          <button
            onClick={() => {
              instrument.dismissAll()
              publish()
            }}
            disabled={threads.length === 0}
          >
            Sciogli tutti
          </button>
        </div>
        {kit.length > 0 && (
          <>
            <p className="eyebrow">Batteria</p>
            <ul className="thread-list">
              {kit.map((piece) => (
                <li key={piece.id}>
                  <div><b>{piece.name}</b></div>
                  <i style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, piece.energy))})` }} />
                </li>
              ))}
            </ul>
          </>
        )}
        {threads.length === 0 ? (
          <p className="empty">
            {kit.length > 0
              ? 'Solo la batteria. Le dita colpiscono i pezzi, non tendono fili.'
              : voice === 'piano'
                ? 'Solo il pianoforte. Le dita sui tasti, non tendono fili.'
                : 'Nessun filo. Avvicina pollice e dito, oppure premi N.'}
          </p>
        ) : (
          <ul className="thread-list">
            {threads.map((thread) => (
              <li key={thread.id}>
                <div>
                  <b>{thread.note}</b>
                  <button
                    className="ghost"
                    onClick={() => {
                      instrument.setVoice(thread.id, nextVoice(thread.voice))
                      publish()
                    }}
                  >
                    {voiceName(thread.voice)}
                  </button>
                  {thread.frozen && <em>fermo</em>}
                  {thread.key && <em>tasto</em>}
                </div>
                <i style={{ transform: `scaleX(${Math.max(0.04, Math.min(1, thread.energy))})` }} />
                <div className="row-actions">
                  <button
                    aria-pressed={thread.solo}
                    onClick={() => {
                      instrument.setSolo(thread.id, !thread.solo)
                      publish()
                    }}
                  >
                    Solo
                  </button>
                  <button
                    aria-pressed={thread.muted}
                    onClick={() => {
                      instrument.setMuted(thread.id, !thread.muted)
                      publish()
                    }}
                  >
                    Muto
                  </button>
                  <button
                    onClick={() => {
                      instrument.dismiss(thread.id)
                      publish()
                    }}
                  >
                    Sciogli
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className="bottom">
        <Controls />
        <p className="hint dock-hint">
          H palco · R giro · T tempo · C click · G griglia · Y armonia · Maiusc+L pulisce · 1–8 voci · N crea · X scioglie
        </p>
      </section>
    </div>
  )
}

function Controls() {
  const s = useStore()
  return (
    <div className="controls">
      <Transport />
      <Slider label="Pizzico" value={s.pinch} min={0.03} max={0.12} step={0.001} display={`${Math.round(s.pinch * 1000) / 10}`} onChange={(pinch) => s.patch({ pinch })} />
      <Slider label="Tenuta" value={s.pinchFrames} min={2} max={10} step={1} display={`${s.pinchFrames}`} onChange={(pinchFrames) => s.patch({ pinchFrames })} />
      <Slider label="Tensione" value={s.tension} min={0.12} max={0.9} step={0.01} display={`${Math.round(s.tension * 100)}%`} onChange={(tension) => s.patch({ tension })} />
      <Slider label="Flick" value={s.flick} min={4} max={36} step={0.5} display={`${s.flick.toFixed(0)}`} onChange={(flick) => s.patch({ flick })} />
      <Slider label="Fili" value={s.maxThreads} min={4} max={28} step={1} display={`${s.maxThreads}`} onChange={(maxThreads) => s.patch({ maxThreads })} />
      <Slider label="Guadagno" value={s.gain} min={0} max={1} step={0.01} display={`${Math.round(s.gain * 100)}`} onChange={(gain) => s.patch({ gain })} />
      <Slider label="Spazio" value={s.space} min={0} max={1} step={0.01} display={`${Math.round(s.space * 100)}`} onChange={(space) => s.patch({ space })} />
      <div className="field">
        <span>Scala</span>
        <div className="seg">
          {SCALES.map((scale) => (
            <button key={scale.id} aria-pressed={s.scale === scale.id} onClick={() => s.setScale(scale.id as ScaleId)}>
              {scale.name}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span>Tonica</span>
        <select value={s.root} onChange={(e) => s.setRoot(Number(e.target.value))}>
          {ROOTS.map((name, index) => (
            <option key={name} value={index}>{name}</option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>Palette</span>
        <div className="seg">
          {PALETTES.map((palette) => (
            <button key={palette.id} aria-pressed={s.palette === palette.id} onClick={() => s.setPalette(palette.id as PaletteId)}>
              {palette.name}
            </button>
          ))}
        </div>
      </div>
      <div className="toggles">
        <button aria-pressed={s.mirror} onClick={() => s.patch({ mirror: !s.mirror })}>Specchio</button>
        <button aria-pressed={s.showWebcam} onClick={() => s.patch({ showWebcam: !s.showWebcam })}>Camera</button>
        <button aria-pressed={s.showSkeleton} onClick={() => s.patch({ showSkeleton: !s.showSkeleton })}>Scheletro</button>
        <button aria-pressed={s.calibrating} onClick={() => s.patch({ calibrating: !s.calibrating })}>Calibra</button>
        <button
          onClick={() =>
            s.patch({ calibration: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 } })
          }
        >
          Riquadro pieno
        </button>
      </div>
    </div>
  )
}

function Presets() {
  const presets = useStore((s) => s.presets)
  const applyPreset = useStore((s) => s.applyPreset)
  const savePreset = useStore((s) => s.savePreset)
  const deletePreset = useStore((s) => s.deletePreset)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [importError, setImportError] = useState('')
  return (
    <div className="presets">
      <div className="chips">
        {presets.map((preset) => (
          <span key={`${preset.builtin ? 'b' : 'u'}-${preset.name}`} className="chip">
            <button onClick={() => applyPreset(preset)}>{preset.name}</button>
            {!preset.builtin && (
              <button aria-label={`Elimina ${preset.name}`} onClick={() => deletePreset(preset.name)}>
                ×
              </button>
            )}
          </span>
        ))}
      </div>
      <div className="preset-actions">
        {naming ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              savePreset(name)
              setName('')
              setNaming(false)
            }}
          >
            <input
              autoFocus
              value={name}
              maxLength={32}
              placeholder="Nome del preset"
              onChange={(event) => setName(event.target.value)}
            />
            <button type="submit">Salva</button>
          </form>
        ) : (
          <button onClick={() => setNaming(true)}>Salva preset</button>
        )}
        <button
          onClick={() => {
            const preset = presetFrom('Fili', useStore.getState())
            const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = 'fili-preset.json'
            link.click()
            URL.revokeObjectURL(url)
          }}
        >
          Esporta
        </button>
        <label className="file">
          Importa
          <input
            type="file"
            accept="application/json"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              try {
                const data = JSON.parse(await file.text()) as unknown
                if (!isPreset(data)) {
                  setImportError('Questo file non è un preset.')
                  return
                }
                setImportError('')
                applyPreset(data)
              } catch {
                setImportError('Non riesco a leggere il file.')
              }
            }}
          />
        </label>
      </div>
      {importError && <p className="fail">{importError}</p>}
    </div>
  )
}

function CalFrame() {
  const calibrating = useStore((s) => s.calibrating)
  const rect = useStore((s) => s.calibration)
  const patch = useStore((s) => s.patch)
  if (!calibrating) return null
  return (
    <div
      className="calib"
      style={{
        left: `${rect.x * 100}%`,
        top: `${rect.y * 100}%`,
        width: `${rect.w * 100}%`,
        height: `${rect.h * 100}%`,
      }}
      onPointerDown={(event) => dragRect(event, 'move', rect, patch)}
    >
      <span>Riquadro utile. Fuori, le dita non suonano.</span>
      {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
        <i
          key={corner}
          className={`handle ${corner}`}
          onPointerDown={(event) => {
            event.stopPropagation()
            dragRect(event, corner, rect, patch)
          }}
        />
      ))}
    </div>
  )
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se'

function dragRect(
  event: React.PointerEvent,
  mode: DragMode,
  origin: Rect,
  patch: (partial: { calibration: Rect }) => void,
) {
  event.preventDefault()
  const startX = event.clientX
  const startY = event.clientY
  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - startX) / window.innerWidth
    const dy = (ev.clientY - startY) / window.innerHeight
    let { x, y, w, h } = origin
    if (mode === 'move') {
      x += dx
      y += dy
    } else {
      if (mode.includes('w')) {
        x += dx
        w -= dx
      }
      if (mode.includes('e')) w += dx
      if (mode.includes('n')) {
        y += dy
        h -= dy
      }
      if (mode.includes('s')) h += dy
    }
    patch({ calibration: fitRect({ x, y, w, h }) })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function fitRect(r: Rect): Rect {
  let { x, y, w, h } = r
  w = Math.max(0.18, w)
  h = Math.max(0.18, h)
  if (w > 1) w = 1
  if (h > 1) h = 1
  x = Math.min(Math.max(0, x), 1 - w)
  y = Math.min(Math.max(0, y), 1 - h)
  return { x, y, w, h }
}

function Slider({
  label, value, min, max, step, display, onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onChange: (value: number) => void
}) {
  return (
    <label className="slider">
      <span>{label}</span>
      <strong>{display}</strong>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  )
}

function nextVoice(voice: VoiceId): VoiceId {
  const order: VoiceId[] = ['string', 'harp', 'bow', 'bell', 'guitar', 'electric']
  return order[(order.indexOf(voice) + 1) % order.length]
}
