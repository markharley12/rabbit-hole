import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { show } from './graph-math.ts'
import { forces } from './truss-math.ts'
import type { Joint } from './truss-math.ts'

export interface TrussParams {
  alt: string
  height: number
  joints: Joint[]
  bars: [string, string][]
  pin: string
  roller: string
  load: { size: number; unit: string; at: string; joints: string[] }
}

const press = (label: string, on: boolean, act: () => void) => ({
  role: 'button',
  tabIndex: 0,
  'aria-label': label,
  'aria-pressed': on,
  onClick: act,
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    act()
  },
})

/** A truss that works out its own forces: tap a joint to move the load there, tap a bar to read what it carries. */
export function Truss({ params }: { params: TrussParams }) {
  const { alt, height, joints, bars, pin, roller, load } = params
  const [at, setAt] = useState(load.at)
  const [bar, setBar] = useState<number | null>(null)
  const f = forces(joints, bars, pin, roller, at, load.size)!
  const place = new Map(joints.map((j) => [j.id, j.at]))
  const kind = (force: number) => (force > 0 ? 'pulled' : force < 0 ? 'pushed' : 'idle')
  const amount = (force: number) => `${show(Math.abs(force), 1)} ${load.unit}`
  const [lx, ly] = place.get(at)!
  // Hung under a joint of the lower edge, stood on any other.
  const hung = ly === Math.max(...joints.map((j) => j.at[1]))
  return (
    <div className="widget-body truss">
      <svg viewBox={`0 0 320 ${height}`} className="widget-svg" role="group" aria-label={alt}>
        {[pin, roller].map((id) => {
          const [x, y] = place.get(id)!
          return (
            <g key={id} className="w-truss-support">
              <path d={`M${x} ${y}l-13 20h26Z`} />
              <text x={x} y={y + 32}>
                ↑ {show(id === pin ? f.pin : f.roller, 1)}
              </text>
            </g>
          )
        })}
        {bars.map(([a, b], i) => {
          const [[x1, y1], [x2, y2]] = [place.get(a)!, place.get(b)!]
          const line = { x1, y1, x2, y2 }
          return (
            <g key={`${a}-${b}`} className={`w-truss-bar ${kind(f.bars[i])}${bar === i ? ' on' : ''}`} {...press(`Bar ${a} to ${b}`, bar === i, () => setBar(i))}>
              <line {...line} className="w-net-touch" />
              {bar === i && <line {...line} className="w-truss-halo" />}
              <line {...line} style={{ strokeWidth: 2 + 5 * Math.min(1, Math.abs(f.bars[i]) / load.size) }} />
            </g>
          )
        })}
        {joints.map((j) => {
          const [x, y] = j.at
          const can = load.joints.includes(j.id)
          return (
            <g key={j.id} className={can ? 'w-truss-joint can' : 'w-truss-joint'} {...(can && press(`Load on ${j.id}`, at === j.id, () => setAt(j.id)))}>
              {can && <circle cx={x} cy={y} r={14} className="w-truss-touch" />}
              <circle cx={x} cy={y} r={8} />
              <text x={x} y={y + 4}>
                {j.id}
              </text>
            </g>
          )
        })}
        <g className="w-truss-load">
          <path d={`M${lx} ${hung ? ly + 11 : ly - 36}v25m-5 -7l5 7l5 -7`} />
          <text x={lx} y={hung ? ly + 50 : ly - 42}>
            {show(load.size, 0)} {load.unit}
          </text>
        </g>
      </svg>
      <ul className="w-graph-key w-truss-key">
        <li className="pulled">pulled</li>
        <li className="pushed">pushed</li>
        <li className="idle">carries nothing</li>
      </ul>
      <div className="w-net-say" aria-live="polite">
        {bar === null ? (
          <p>The thicker a bar, the larger its force.</p>
        ) : (
          <p>
            Bar {bars[bar][0]}{bars[bar][1]}: <strong>{f.bars[bar] ? `${kind(f.bars[bar])} with ${amount(f.bars[bar])}` : 'carries nothing'}</strong>
          </p>
        )}
        <p className="w-box-hint">Tap a ringed joint to put the load there. Tap a bar to read its force.</p>
      </div>
    </div>
  )
}
