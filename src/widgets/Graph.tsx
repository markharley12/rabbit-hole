import { useMemo, useState } from 'react'
import type { Tone } from './drawing-math.ts'
import { between, compile, powerTicks, show, showPower, ticks, visible } from './graph-math.ts'
import type { Env } from './graph-math.ts'
import { scale } from './svg.ts'

interface Axis {
  label: string
  min: number
  max: number
}
interface Curve {
  name: string
  tone: Exclude<Tone, 'plain' | 'none'>
  y?: string
  points?: [number, number][]
  dash?: boolean
}
interface Slider {
  id: string
  label: string
  min: number
  max: number
  step: number
  start: number
  places?: number
  unit?: string
}
export interface GraphParams {
  alt: string
  x: Axis
  y: Axis & { powers?: string }
  curves: Curve[]
  sliders?: Slider[]
  trace?: { start: number; step: number; places?: number; unit?: string; yPlaces?: number; yUnit?: string }
  marks?: { text: string; at: [number, number]; align?: 'start' | 'middle' | 'end' }[]
  readouts?: { label: string; value: string; places?: number; unit?: string }[]
}

const W = 320
const H = 210
const PAD = { left: 40, right: 12, top: 24, bottom: 38 }
const SAMPLES = 240

const withUnit = (text: string, unit?: string) => (unit ? `${text} ${unit}` : text)

/**
 * A graph with round axes: curves by formula or by points, sliders that change
 * the formulas, a line to move along x that reads the curves off, and numbers
 * worked out from the sliders.
 */
export function Graph({ params }: { params: GraphParams }) {
  const { alt, x, y, curves, sliders = [], trace, marks = [], readouts = [] } = params
  const [values, setValues] = useState<Env>(() => Object.fromEntries(sliders.map((s) => [s.id, s.start])))
  const [at, setAt] = useState(trace?.start ?? x.min)
  const letters = useMemo(() => [...sliders.map((s) => s.id), 'x'], [sliders])
  const formulas = useMemo(() => curves.map((c) => (c.y === undefined ? null : compile(c.y, letters))), [curves, letters])
  const sums = useMemo(() => readouts.map((r) => compile(r.value, letters)), [readouts, letters])
  const sx = scale([x.min, x.max], [PAD.left, W - PAD.right])
  const sy = scale([y.min, y.max], [H - PAD.bottom, PAD.top])

  const heightAt = (i: number, where: number) => formulas[i]?.({ ...values, x: where }) ?? between(curves[i].points ?? [], where)
  const lines = curves.map((curve, i) => {
    const points = curve.points ?? Array.from({ length: SAMPLES + 1 }, (_, n): [number, number] => {
      const where = x.min + ((x.max - x.min) * n) / SAMPLES
      return [where, heightAt(i, where)]
    })
    return visible(points, y.min, y.max).map((run) => run.map(([a, b]) => `${sx.to(a).toFixed(1)},${sy.to(b).toFixed(1)}`).join(' '))
  })

  return (
    <div className="widget-body graph">
      <svg viewBox={`0 0 ${W} ${H}`} className="widget-svg" role="img" aria-label={alt}>
        {ticks(x.min, x.max, 5).map((t) => (
          <g key={`x${t}`}>
            <line className="w-grid" x1={sx.to(t)} x2={sx.to(t)} y1={PAD.top} y2={H - PAD.bottom} />
            <text className="w-tick" x={sx.to(t)} y={H - PAD.bottom + 14} textAnchor="middle">
              {show(t)}
            </text>
          </g>
        ))}
        {(y.powers === undefined ? ticks(y.min, y.max, 4) : powerTicks(y.min, y.max)).map((t) => (
          <g key={`y${t}`}>
            <line className="w-grid" x1={PAD.left} x2={W - PAD.right} y1={sy.to(t)} y2={sy.to(t)} />
            <text className="w-tick" x={PAD.left - 5} y={sy.to(t) + 4} textAnchor="end">
              {y.powers === undefined ? show(t) : showPower(t, y.powers)}
            </text>
          </g>
        ))}
        <line className="w-axis" x1={PAD.left} x2={W - PAD.right} y1={sy.to(Math.max(y.min, Math.min(0, y.max)))} y2={sy.to(Math.max(y.min, Math.min(0, y.max)))} />
        <line className="w-axis" x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={H - PAD.bottom} />
        <text className="w-graph-title" x={4} y={13}>
          {y.label}
        </text>
        <text className="w-graph-title" x={W - PAD.right} y={H - 6} textAnchor="end">
          {x.label}
        </text>
        {lines.map((runs, i) =>
          runs.map((run, n) => <polyline key={`${i}-${n}`} className={`w-draw w-graph-curve tone-${curves[i].tone}${curves[i].dash ? ' dash' : ''}`} points={run} />),
        )}
        {marks.map((mark, i) => (
          <text key={i} className="w-graph-mark" x={sx.to(mark.at[0])} y={sy.to(mark.at[1])} dy={4} textAnchor={mark.align ?? 'middle'}>
            {mark.text}
          </text>
        ))}
        {trace && (
          <g>
            <line className="w-graph-trace" x1={sx.to(at)} x2={sx.to(at)} y1={PAD.top} y2={H - PAD.bottom} />
            {curves.map((curve, i) => {
              const height = heightAt(i, at)
              return height >= y.min && height <= y.max ? <circle key={curve.name} className={`w-draw strong tone-${curve.tone}`} cx={sx.to(at)} cy={sy.to(height)} r={4} /> : null
            })}
          </g>
        )}
      </svg>
      <ul className="w-graph-key">
        {curves.map((curve, i) => (
          <li key={curve.name}>
            <svg viewBox="0 0 18 8" aria-hidden="true">
              <line className={`w-draw w-graph-curve tone-${curve.tone}${curve.dash ? ' dash' : ''}`} x1={1} x2={17} y1={4} y2={4} />
            </svg>
            {curve.name}
            {trace && <output> {y.powers === undefined ? withUnit(show(heightAt(i, at), trace.yPlaces), trace.yUnit) : showPower(heightAt(i, at), y.powers)}</output>}
          </li>
        ))}
      </ul>
      {(trace || sliders.length > 0) && (
        <div className="w-sliders">
          {sliders.map((s) => (
            <label key={s.id}>
              <span>
                {s.label} <output>{withUnit(show(values[s.id], s.places), s.unit)}</output>
              </span>
              <input type="range" aria-label={s.label} min={s.min} max={s.max} step={s.step} value={values[s.id]} onChange={(e) => setValues({ ...values, [s.id]: Number(e.target.value) })} />
            </label>
          ))}
          {trace && (
            <label>
              <span>
                {x.label} <output>{withUnit(show(at, trace.places), trace.unit)}</output>
              </span>
              <input type="range" aria-label={x.label} min={x.min} max={x.max} step={trace.step} value={at} onChange={(e) => setAt(Number(e.target.value))} />
            </label>
          )}
        </div>
      )}
      {readouts.length > 0 && (
        <dl className="w-readout">
          {readouts.map((r, i) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>{withUnit(show(sums[i]({ ...values, x: at }), r.places), r.unit)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
