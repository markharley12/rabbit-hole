import { useEffect, useMemo, useRef, useState } from 'react'
import { show } from './graph-math.ts'
import { QUIET_AFTER, TURN, wave, wholeRatio } from './notes-math.ts'
import { Player } from './sound.ts'

export interface NotesParams {
  /** What there is to hear, for someone who cannot hear it. */
  alt: string
  notes: { id: string; name: string; hz: number; tone?: string; noKey?: boolean }[]
  /** How many sines make up a note: 1 is a pure tone. */
  overtones?: number
  /** Offer a switch between a pure tone and one with its overtones. */
  pureSwitch?: boolean
  slider?: { note: string; min: number; max: number; step: number; readout?: boolean }
  play?: { name: string; notes: string[]; inTurn?: boolean; seconds?: number }[]
  /** Draw the sum of what sounds, over this many milliseconds. */
  wave?: number
  /** Do not show frequencies, ratio or beats: he is to judge by ear. */
  hidden?: boolean
}

const TONES = ['blue', 'red', 'green', 'purple', 'amber', 'teal', 'pink', 'brown']
const [W, H] = [320, 90]
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && b.every((id) => a.includes(id))

/** Notes to tap and hear, alone and together, with the wave they add up to. */
export function Notes({ params }: { params: NotesParams }) {
  const { alt, notes, overtones: full = 6, pureSwitch, slider, play = [], wave: ms, hidden } = params
  const [on, setOn] = useState<string[]>([])
  const [turn, setTurn] = useState<{ tune: number; at: number } | null>(null)
  const [moved, setMoved] = useState(() => notes.find((n) => n.id === slider?.note)?.hz ?? 0)
  const [pure, setPure] = useState(false)
  const player = useRef<Player | null>(null)
  const overtones = pure ? 1 : full

  const sounding = useMemo(() => (turn ? [play[turn.tune].notes[turn.at]] : on), [turn, on, play])
  const voices = useMemo(
    () => notes.filter((n) => sounding.includes(n.id)).map((n) => ({ ...n, hz: n.id === slider?.note ? moved : n.hz })),
    [notes, sounding, slider, moved],
  )
  const stop = () => {
    setOn([])
    setTurn(null)
  }

  useEffect(() => {
    player.current ??= new Player(() => {
      setOn([])
      setTurn(null)
    })
    player.current.play(voices, overtones)
    if (!voices.length) return
    const timer = setTimeout(stop, QUIET_AFTER) // any change starts it again
    return () => clearTimeout(timer)
  }, [voices, overtones])

  useEffect(() => {
    if (!turn) return
    const more = turn.at + 1 < play[turn.tune].notes.length
    const timer = setTimeout(() => setTurn(more ? { ...turn, at: turn.at + 1 } : null), (play[turn.tune].seconds ?? TURN) * 1000)
    return () => clearTimeout(timer)
  }, [turn, play])

  // Silence when he leaves the screen or the app.
  useEffect(() => {
    const hide = () => document.hidden && stop()
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      player.current?.close()
      player.current = null
    }
  }, [])

  const toggle = (id: string) => {
    setTurn(null)
    setOn(sounding.includes(id) ? sounding.filter((x) => x !== id) : [...(turn ? [] : on), id])
  }
  const start = (tune: number) => {
    const { notes: ids, inTurn } = play[tune]
    const again = inTurn ? turn?.tune === tune : !turn && same(on, ids)
    setOn(again || inTurn ? [] : ids)
    setTurn(inTurn && !again ? { tune, at: 0 } : null)
  }

  const places = slider ? (String(slider.step).split('.')[1] ?? '').length : 0
  const hzOf = (id: string, hz: number) => (id === slider?.note ? show(moved, places) : show(hz, Number.isInteger(hz) ? 0 : 1))
  const [low, high] = voices.length === 2 ? voices.map((v) => v.hz).sort((a, b) => a - b) : []
  const apart = low === undefined ? 0 : high - low
  const whole = low === undefined ? null : wholeRatio(high / low)
  const line = useMemo(
    () => (ms ? wave(voices.map((v) => v.hz), overtones, ms).map(([x, y]) => `${(x * W).toFixed(2)},${(H / 2 - y * (H / 2 - 4)).toFixed(1)}`).join(' ') : ''),
    [ms, voices, overtones],
  )

  if (!Player.possible) return <p className="widget-missing">This browser can't play sound, so the notes stay silent here.</p>
  return (
    <div className="widget-body notes" role="group" aria-label={alt}>
      <div className="w-keys">
        {notes.map((n, i) => !n.noKey && (
          <button key={n.id} className={`w-key tone-${n.tone ?? TONES[i % TONES.length]}`} aria-pressed={sounding.includes(n.id)} onClick={() => toggle(n.id)}>
            {n.name}
            {!hidden && <small>{hzOf(n.id, n.hz)} Hz</small>}
          </button>
        ))}
      </div>
      {slider && (
        <div className="w-sliders">
          <label>
            <span>
              Pitch of {notes.find((n) => n.id === slider.note)!.name} {(!hidden || slider.readout) && <output>{show(moved, places)} Hz</output>}
            </span>
            <input type="range" min={slider.min} max={slider.max} step={slider.step} value={moved} onChange={(event) => setMoved(Number(event.target.value))} />
          </label>
        </div>
      )}
      {(play.length > 0 || pureSwitch) && (
        <div className="w-draw-frames">
          {play.map((p, i) => (
            <button key={p.name} className="small-button" aria-pressed={p.inTurn ? turn?.tune === i : !turn && same(on, p.notes)} onClick={() => start(i)}>
              {p.name}
            </button>
          ))}
          {pureSwitch && (
            <button className="small-button" aria-pressed={pure} onClick={() => setPure(!pure)}>
              Pure tones
            </button>
          )}
        </div>
      )}
      {ms && (
        <svg viewBox={`0 0 ${W} ${H + 15}`} className="widget-svg" role="img" aria-label={`The wave of what is sounding, over ${ms} milliseconds`}>
          <rect className="w-trace-strip" x={1} y={1} width={W - 2} height={H - 2} />
          <line className="w-trace-zero" x1={1} x2={W - 1} y1={H / 2} y2={H / 2} />
          {line && <polyline className="w-sound-wave" points={line} />}
          <text className="w-sound-ms" x={W - 1} y={H + 11}>
            {ms} ms
          </text>
        </svg>
      )}
      <div className="w-sound-say" aria-live="polite">
        {!voices.length ? (
          <p className="w-box-hint">Tap to start and to stop. Silent? Turn up the media volume.</p>
        ) : low !== undefined && !hidden ? (
          <p>
            Ratio {show(high / low, 3)}
            {whole && ` = ${whole}`}. {show(apart, apart < 20 ? Math.max(places, 1) : 0)} Hz apart
            {apart > 0 && apart <= 15 && `: ${show(apart, Math.max(places, 1))} beats a second`}.
          </p>
        ) : (
          <p>{voices.map((v) => v.name).join(' + ')}</p>
        )}
        {voices.length > 0 && (
          <button className="small-button" onClick={stop}>
            Stop
          </button>
        )}
      </div>
    </div>
  )
}
