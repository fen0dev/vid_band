import { Scene } from './visual/Scene'
import { Gate, Hud } from './ui/Hud'
import { useStore } from './store'

export function App() {
  const started = useStore((s) => s.started)
  return (
    <div className="app">
      <Scene />
      <div className="vignette" />
      {started ? <Hud /> : <Gate />}
    </div>
  )
}
