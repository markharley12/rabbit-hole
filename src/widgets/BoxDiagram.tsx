import { useId, useMemo, useState } from 'react'
import { BOX_H, BOX_W, WIDTH, arrivesBy, layoutDiagram } from './box-diagram-math.ts'
import type { Arrow, DiagramStep, Part } from './box-diagram-math.ts'

export interface BoxDiagramParams {
  parts: Part[]
  arrows: Arrow[]
  steps?: DiagramStep[]
}

const LINE = 14

/**
 * Boxes joined by arrows: tap a box to read what it does or, when the diagram
 * has steps, go through them in order with the box and the arrow into it lit.
 */
export function BoxDiagram({ params }: { params: BoxDiagramParams }) {
  const { parts, arrows, steps = [] } = params
  const { height, boxes, lines } = useMemo(() => layoutDiagram(parts, arrows), [parts, arrows])
  // `at` is the step reached (-1: not begun). A tapped box is read on top of it, so the walk is never lost.
  const [at, setAt] = useState(-1)
  const [tapped, setTapped] = useState<string | null>(null)
  const marker = `arrow-${useId().replace(/[^A-Za-z0-9-]/g, '')}`

  const step = tapped === null ? steps[at] : undefined
  const shown = tapped ?? step?.part
  const part = parts.find((p) => p.id === shown)
  const lit = step ? arrivesBy(steps, at) : undefined
  const go = (to: number) => {
    setTapped(null)
    setAt(to)
  }

  return (
    <div className="widget-body box-diagram">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} className="widget-svg" role="group" aria-label="Diagram: tap a part to see what it does">
        <defs>
          {['', '-lit'].map((kind) => (
            <marker key={kind} id={marker + kind} className={`w-box-head${kind}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 8 4 0 8Z" />
            </marker>
          ))}
        </defs>
        {lines.map(({ arrow, ...ends }) => {
          const on = lit?.from === arrow.from && lit.to === arrow.to
          return <line key={`${arrow.from} ${arrow.to}`} className={on ? 'w-box-arrow lit' : 'w-box-arrow'} {...ends} markerEnd={`url(#${marker}${on ? '-lit' : ''})`} />
        })}
        {boxes.map(({ part: p, x, y, lines: name }) => (
          <g
            key={p.id}
            className={p.id === shown ? 'w-box on' : 'w-box'}
            role="button"
            tabIndex={0}
            aria-label={p.name}
            aria-pressed={p.id === shown}
            onClick={() => setTapped(p.id)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              setTapped(p.id)
            }}
          >
            <rect x={x} y={y} width={BOX_W} height={BOX_H} rx={8} />
            {name.map((line, i) => (
              <text key={i} x={x + BOX_W / 2} y={y + BOX_H / 2 + (i - (name.length - 1) / 2) * LINE}>
                {line}
              </text>
            ))}
          </g>
        ))}
      </svg>
      <div className="w-box-say" aria-live="polite">
        {part ? (
          <>
            <p className="w-box-name">
              {part.name}
              {step && <span> · step {at + 1} of {steps.length}</span>}
            </p>
            <p>{step ? step.say : part.say}</p>
          </>
        ) : (
          <p className="w-box-hint">{steps.length ? 'Tap a part to see what it does, or go through it in order.' : 'Tap a part to see what it does.'}</p>
        )}
      </div>
      {steps.length > 0 && (
        <div className="w-box-walk">
          {at >= 0 && (
            <button className="small-button" onClick={() => go(at - 1)} disabled={at === 0}>
              Back
            </button>
          )}
          {at < 0 ? (
            <button className="small-button" onClick={() => go(0)}>
              Go through it
            </button>
          ) : at < steps.length - 1 ? (
            <button className="small-button" onClick={() => go(at + 1)}>
              Next step
            </button>
          ) : (
            <button className="small-button" onClick={() => go(0)}>
              Start again
            </button>
          )}
        </div>
      )}
    </div>
  )
}
