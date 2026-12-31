import { useState } from 'react'
import { BOX, height, number, place, settle, tick, wires } from './logic-math.ts'
import type { Gate, Input, Kind, Lamp, Values } from './logic-math.ts'
import { press } from './press.ts'

export interface LogicParams {
  alt: string
  cols: number
  rows: number
  inputs: Input[]
  gates: Gate[]
  lamps: Lamp[]
  /** Wires read together as a binary number, the largest place first. */
  read?: { name: string; bits: string[]; signed?: boolean }[]
  /** A truth table that fills in as he tries each setting. */
  table?: boolean
  /** A flip travels one gate at a time, as he presses Step. */
  delay?: boolean
}

const SAYS: Record<Kind, string> = {
  not: '1 when its input is 0.',
  and: '1 only when every input is 1.',
  or: '1 when any input is 1.',
  nand: '0 only when every input is 1.',
  nor: '1 only when every input is 0.',
  xor: '1 when an odd number of inputs are 1.',
  adder: 'counts the 1s coming in. S is the ones place of the count, C the twos place.',
}
const bit = (on: boolean | undefined) => (on ? '1' : '0')

/** Logic gates he can feed: tap an input to flip it and see every wire follow. */
export function Logic({ params }: { params: LogicParams }) {
  const { alt, cols, rows, inputs, gates, lamps, read = [], table, delay } = params
  const [values, setValues] = useState<Values>(() => settle(gates, Object.fromEntries(inputs.map((i) => [i.id, i.on ?? false]))) ?? {})
  const [tapped, setTapped] = useState<string | null>(null)
  const setting = (v: Values) => inputs.map((i) => bit(v[i.id])).join('')
  const [seen, setSeen] = useState<Record<string, string>>(() => ({ [setting(values)]: lamps.map((l) => bit(values[l.from])).join('') }))
  const [steps, setSteps] = useState(0)
  const settled = tick(gates, values) === values
  const flip = (id: string) => {
    if (delay) {
      setValues({ ...values, [id]: !values[id] })
      setSteps(0)
      return
    }
    const next = settle(gates, { ...Object.fromEntries(inputs.map((i) => [i.id, values[i.id]])), [id]: !values[id] }, values)
    if (!next) return
    setValues(next)
    setSeen({ ...seen, [setting(next)]: lamps.map((l) => bit(next[l.from])).join('') })
  }
  const gate = gates.find((g) => g.id === tapped)
  const lines = wires(inputs, gates, lamps, cols)
  // Live wires last, so that they lie over the others where they cross.
  const drawn = [...lines.filter((w) => !values[w.from]), ...lines.filter((w) => values[w.from])]
  return (
    <div className="widget-body logic">
      <svg viewBox={`0 -8 320 ${height(rows) + 8}`} className="widget-svg" role="group" aria-label={alt}>
        {drawn.map((w, i) => (
          <polyline key={i} className={values[w.from] ? 'w-logic-wire on' : 'w-logic-wire'} points={w.points.map((p) => p.join()).join(' ')} />
        ))}
        {/* A dot where one source splits; a crossing without one does not join. */}
        {lines.map((w, i) =>
          lines.findIndex((o) => o.from === w.from) !== i ? (
            <circle key={i} className={values[w.from] ? 'w-logic-dot on' : 'w-logic-dot'} r={2.6} cx={split(lines.filter((o) => o.from === w.from).map((o) => o.points), w.points)[0]} cy={split(lines.filter((o) => o.from === w.from).map((o) => o.points), w.points)[1]} />
          ) : null,
        )}
        {gates.map((g) => {
          const [x, y] = place(g.col, g.row, cols)
          return (
            <g key={g.id} className={tapped === g.id ? 'w-logic-gate on' : 'w-logic-gate'} {...press(`${g.kind.toUpperCase()} gate`, tapped === g.id, () => setTapped(tapped === g.id ? null : g.id))}>
              <rect x={x - BOX[0] / 2} y={y - BOX[1] / 2} width={BOX[0]} height={BOX[1]} rx={6} />
              {g.kind === 'adder' ? (
                <>
                  <text x={x - 5} y={y + 4}>ADD</text>
                  <text className="w-logic-pin" x={x + 16} y={y - 4}>S</text>
                  <text className="w-logic-pin" x={x + 16} y={y + 11}>C</text>
                </>
              ) : (
                <text x={x} y={y + 4}>{g.kind.toUpperCase()}</text>
              )}
            </g>
          )
        })}
        {inputs.map((n) => {
          const [x, y] = place(n.col, n.row, cols)
          return (
            <g key={n.id} className={values[n.id] ? 'w-logic-in on' : 'w-logic-in'} {...press(`${n.name} is ${bit(values[n.id])}`, values[n.id], () => flip(n.id))}>
              <rect className="w-logic-touch" x={x - 26} y={y - 20} width={48} height={40} />
              <rect x={x - 22} y={y - 14} width={38} height={28} rx={14} />
              <text x={x - 3} y={y + 5}>
                {n.name} {bit(values[n.id])}
              </text>
            </g>
          )
        })}
        {lamps.map((l) => {
          const [x, y] = place(l.col, l.row, cols)
          return (
            <g key={l.name} className={values[l.from] ? 'w-logic-lamp on' : 'w-logic-lamp'} role="img" aria-label={`${l.name} is ${bit(values[l.from])}`}>
              <circle cx={x} cy={y} r={13} />
              <text x={x} y={y + 5}>{bit(values[l.from])}</text>
              <text className="w-logic-name" x={x} y={y - 17}>{l.name}</text>
            </g>
          )
        })}
      </svg>
      {delay && (
        <div className="w-logic-time">
          <button className="small-button" disabled={settled} onClick={() => { setValues(tick(gates, values)); setSteps(steps + 1) }}>Step</button>
          <p aria-live="polite">{settled ? (steps ? `Settled after ${steps} step${steps === 1 ? '' : 's'}.` : 'Settled. Flip inputs, then step.') : `Step ${steps}: not settled yet.`}</p>
        </div>
      )}
      {read.length > 0 && (
        <p className="w-logic-read" aria-live="polite">
          {read.map((r) => (
            <span key={r.name}>
              {r.name} = {r.bits.map((b) => bit(values[b])).join('')} = <strong>{number(r.bits.map((b) => values[b]), r.signed)}</strong>
            </span>
          ))}
        </p>
      )}
      {table && (
        <table className="w-logic-table">
          <thead>
            <tr>
              {inputs.map((i) => <th key={i.id}>{i.name}</th>)}
              {lamps.map((l) => <th key={l.name} className="out">{l.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: 2 ** inputs.length }, (_, n) => n.toString(2).padStart(inputs.length, '0')).map((key) => (
              <tr key={key} className={key === setting(values) ? 'now' : undefined}>
                {[...key].map((b, i) => <td key={i}>{b}</td>)}
                {lamps.map((l, i) => <td key={l.name} className="out">{seen[key]?.[i] ?? '?'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="w-box-hint" aria-live="polite">{gate ? `${gate.kind === 'adder' ? 'This adder' : `${gate.kind.toUpperCase()}:`} ${SAYS[gate.kind]}` : 'Tap an input to flip it, or a gate for its rule.'}</p>
    </div>
  )
}

/** Where a wire leaves an earlier one from the same source: the last corner they share. */
function split(all: [number, number][][], mine: [number, number][]): [number, number] {
  const other = all[0]
  let at = mine[0]
  for (let i = 1; i < Math.min(mine.length, other.length); i++) {
    if (mine[i][0] === other[i][0] && mine[i][1] === other[i][1]) at = mine[i]
    else {
      // The same direction for a while: they part where the shorter one turns.
      const level = mine[i][1] === other[i][1] && mine[i][1] === at[1]
      const along = level ? 0 : 1
      if (level || (mine[i][0] === other[i][0] && mine[i][0] === at[0])) {
        const [a, b] = [mine[i][along] - at[along], other[i][along] - at[along]]
        if (a * b > 0) return Math.abs(a) < Math.abs(b) ? mine[i] : other[i]
      }
      break
    }
  }
  return at
}
