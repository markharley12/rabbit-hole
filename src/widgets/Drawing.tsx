import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LINE, WIDTH, blockFaces, copies, isIn, pathThrough, placeLabel } from './drawing-math.ts'
import type { Label, Shape } from './drawing-math.ts'

export interface DrawingParams {
  alt: string
  height: number
  parts?: { id: string; name: string; say: string }[]
  frames?: { name: string; say: string }[]
  shapes: Shape[]
  labels?: Label[]
}

function Outline({ shape, marker }: { shape: Shape; marker: string }) {
  switch (shape.kind) {
    case 'rect':
      return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={shape.round} />
    case 'ellipse':
      return <ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} />
    case 'polygon':
      return <path d={pathThrough(shape.points, shape.curve, true)} />
    case 'block':
      return Object.entries(blockFaces(shape)).map(([face, points]) => <path key={face} className={`w-draw-${face}`} d={pathThrough(points, false, true)} />)
    case 'line':
      return (
        <path
          d={pathThrough(shape.points, shape.curve)}
          markerEnd={shape.arrow && `url(#${marker})`}
          markerStart={shape.arrow === 'both' ? `url(#${marker})` : undefined}
        />
      )
  }
}

/**
 * A labelled drawing made of plain shapes. With parts, a tap on one (or on its label)
 * says what it is; with frames, a row of buttons shows one version at a time.
 */
export function Drawing({ params }: { params: DrawingParams }) {
  const { alt, height, parts = [], frames = [], shapes, labels = [] } = params
  const [frame, setFrame] = useState(1)
  const [tapped, setTapped] = useState<string | null>(null)
  const marker = `draw-${useId().replace(/[^A-Za-z0-9-]/g, '')}`

  const drawn = shapes.filter((s) => isIn(s, frame))
  const named = labels.filter((l) => isIn(l, frame))
  const part = parts.find((p) => p.id === tapped)
  const nameOf = (id?: string) => parts.find((p) => p.id === id)?.name

  // One thing per part takes the keyboard and speaks its name: its first label, or else its first shape.
  const spoken = new Map<string, Label | Shape>()
  for (const thing of [...named, ...drawn]) if (thing.part && !spoken.has(thing.part)) spoken.set(thing.part, thing)
  const tap = (thing: Label | Shape) => {
    const id = thing.part
    if (!id) return {}
    const press = { onClick: () => setTapped(id) }
    if (spoken.get(id) !== thing) return press
    return {
      ...press,
      role: 'button',
      tabIndex: 0,
      'aria-label': nameOf(id),
      'aria-pressed': id === tapped,
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        setTapped(id)
      },
    }
  }
  const classes = (base: string, thing: Label | Shape) => [base, thing.part && 'tap', thing.part && thing.part === tapped && 'on'].filter(Boolean).join(' ')

  const say = part ?? frames[frame - 1]
  return (
    <div className="widget-body drawing">
      {frames.length > 0 && (
        <div className="w-draw-frames" role="group" aria-label="Versions of the picture">
          {frames.map((f, i) => (
            <button
              key={f.name}
              className="small-button"
              aria-pressed={i + 1 === frame}
              onClick={() => {
                setFrame(i + 1)
                setTapped(null)
              }}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}
      <svg viewBox={`0 0 ${WIDTH} ${height}`} className="widget-svg" role={parts.length ? 'group' : 'img'} aria-label={alt}>
        <defs>
          <marker id={marker} className="w-draw-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0 0 8 4 0 8Z" />
          </marker>
        </defs>
        {drawn.map((shape, i) => {
          const base = [
            'w-draw',
            `w-draw-${shape.kind}`,
            `tone-${shape.tone ?? 'grey'}`,
            'strong' in shape && shape.strong && 'strong',
            shape.dash && 'dash',
            shape.kind === 'line' && shape.thick && 'thick',
          ]
          return (
            <g key={i} className={classes(base.filter(Boolean).join(' '), shape)} {...tap(shape)}>
              {copies(shape).map(([dx, dy], n) => (
                <g key={n} transform={dx || dy ? `translate(${dx} ${dy})` : undefined}>
                  <Outline shape={shape} marker={marker} />
                </g>
              ))}
            </g>
          )
        })}
        {named.map((label, i) => {
          const { lines, x, y, w, h, leader } = placeLabel(label)
          return (
            <g key={i} className={classes('w-draw-label', label)} {...tap(label)}>
              {leader && <line x1={leader[0][0]} y1={leader[0][1]} x2={leader[1][0]} y2={leader[1][1]} />}
              {leader && <circle cx={leader[1][0]} cy={leader[1][1]} r={2} />}
              {/* A finger is wider than a word is high. */}
              {label.part && <rect className="w-draw-touch" x={x - 4} y={y - 6} width={w + 8} height={h + 12} rx={4} />}
              {lines.map((line, n) => (
                <text key={n} x={label.at[0]} y={y + (n + 0.5) * LINE} textAnchor={label.align ?? 'middle'}>
                  {line}
                </text>
              ))}
            </g>
          )
        })}
      </svg>
      {(parts.length > 0 || frames.length > 0) && (
        <div className="w-draw-say" aria-live="polite">
          {say ? (
            <>
              <p className="w-box-name">{say.name}</p>
              <p>{say.say}</p>
            </>
          ) : (
            <p className="w-box-hint">Tap a part to see what it is.</p>
          )}
        </div>
      )}
    </div>
  )
}
