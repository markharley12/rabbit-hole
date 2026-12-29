import { useState } from 'react'
import { chances, pickAt } from './chance-math.ts'
import type { Outcome } from './chance-math.ts'
import { show } from './graph-math.ts'

export interface ChanceParams {
  outcomes: Outcome[]
  /** What one draw is: "Draw a token", "Roll once". */
  draw: string
  many?: number
  temperature?: { min: number; max: number; start: number }
  /** Do not show the true shares: he estimates them from the draws. */
  hidden?: boolean
}

/** Draw at random from given chances, once or many times, and watch the tally close in on them (or not yet). */
export function Chance({ params }: { params: ChanceParams }) {
  const { outcomes, draw, many = 100, temperature, hidden } = params
  const [heat, setHeat] = useState(temperature?.start)
  const [tally, setTally] = useState<number[]>(() => outcomes.map(() => 0))
  const [last, setLast] = useState<number[]>([])
  const shares = chances(outcomes, heat)
  const total = tally.reduce((a, b) => a + b, 0)
  const clear = () => {
    setTally(outcomes.map(() => 0))
    setLast([])
  }
  const go = (times: number) => {
    const drawn = Array.from({ length: times }, () => pickAt(shares, Math.random()))
    setTally(tally.map((n, i) => n + drawn.filter((d) => d === i).length))
    setLast([...last, ...drawn].slice(-8))
  }
  const percent = (x: number) => `${show(100 * x, 1)}%`
  return (
    <div className="widget-body chance">
      <ul className="w-chance-rows">
        {outcomes.map((o, i) => (
          <li key={o.name} className={`tone-${o.tone ?? 'blue'}`}>
            <span>{o.name}</span>
            <span className="w-chance-track" aria-hidden="true">
              <span className="w-chance-got" style={{ width: percent(total ? tally[i] / total : 0) }} />
              {!hidden && <span className="w-chance-true" style={{ left: percent(shares[i]) }} />}
            </span>
            <span className="w-chance-say">
              {total ? percent(tally[i] / total) : '–'}
              {!hidden && <small> of {percent(shares[i])}</small>}
            </span>
          </li>
        ))}
      </ul>
      <p className="w-box-hint">
        {hidden ? 'Bar: how often it has come up.' : 'Bar: how often it has come up. Black line: its chance.'}
      </p>
      <div className="w-net-say" aria-live="polite">
        <p>
          {total === 0 ? 'Nothing drawn yet.' : `${total.toLocaleString('en-GB')} drawn. Last: ${last.map((i) => outcomes[i].name).join(', ')}`}
        </p>
      </div>
      {temperature && (
        <div className="w-sliders">
          <label>
            <span>
              temperature <output>{show(heat!, 1)}</output>
            </span>
            <input
              type="range"
              aria-label="temperature"
              min={temperature.min}
              max={temperature.max}
              step={0.1}
              value={heat}
              onChange={(event) => {
                setHeat(Number(event.target.value))
                clear() // draws at another temperature have other chances
              }}
            />
          </label>
        </div>
      )}
      <div className="w-draw-frames">
        <button className="small-button" onClick={() => go(1)}>
          {draw}
        </button>
        <button className="small-button" onClick={() => go(many)}>
          {many.toLocaleString('en-GB')} times
        </button>
        {total > 0 && (
          <button className="small-button" onClick={clear}>
            Start again
          </button>
        )}
      </div>
    </div>
  )
}
