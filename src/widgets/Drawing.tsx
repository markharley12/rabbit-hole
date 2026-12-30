import { useContext, useEffect, useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { LINE, WIDTH, blockFaces, copies, isIn, moved, pathThrough, placeLabel } from './drawing-math.ts'
import type { Label, Shape } from './drawing-math.ts'
import { show } from './graph-math.ts'
import { PickContext } from './pick.ts'
import { Traces } from './Traces.tsx'
import type { Strip } from './Traces.tsx'

export interface DrawingParams {
  alt: string
  height: number
  parts?: { id: string; name: string; say: string }[]
  frames?: { name: string; say: string }[]
  slide?: { label: string; from: number; to: number; places?: number; unit?: string }
  /** With a slide: what is measured as it moves. */
  traces?: Strip[]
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
 * says what it is; with frames, a row of buttons shows one version at a time; with a
 * slide, a slider moves whatever has stops, and Play runs it from end to end. On a question
 * answered by tapping the picture, a tap on a part picks it instead.
 */
const PLAY_MS = 5000

export function Drawing({ params }: { params: DrawingParams }) {
  const { alt, height, parts = [], frames = [], slide, traces, shapes, labels = [] } = params
  const [frame, setFrame] = useState(1)
  const [tapped, setTapped] = useState<string | null>(null)
  const pick = useContext(PickContext)
  const marker = `draw-${useId().replace(/[^A-Za-z0-9-]/g, '')}`

  const [place, setPlace] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    let last: number | null = null
    let asked = 0
    const step = (now: number) => {
      const passed = last === null ? 0 : (now - last) / PLAY_MS
      last = now
      setPlace((p) => Math.min(1, p + passed))
      asked = requestAnimationFrame(step)
    }
    asked = requestAnimationFrame(step)
    return () => cancelAnimationFrame(asked)
  }, [playing])
  if (playing && place >= 1) setPlaying(false)

  const drawn = shapes.filter((s) => isIn(s, frame)).map((s) => moved(s, place))
  const named = labels.filter((l) => isIn(l, frame)).map((l) => moved(l, place))
  const part = pick ? undefined : parts.find((p) => p.id === tapped)
  const isOn = (id: string) => (pick ? pick.picked.has(id) : id === tapped)
  const nameOf = (id?: string) => parts.find((p) => p.id === id)?.name

  // One thing per part takes the keyboard and speaks its name: its first label, or else its first shape.
  const spoken = new Map<string, Label | Shape>()
  for (const thing of [...named, ...drawn]) if (thing.part && !spoken.has(thing.part)) spoken.set(thing.part, thing)
  const tap = (thing: Label | Shape) => {
    const id = thing.part
    if (!id) return {}
    const act = () => (pick ? pick.onPick(id) : setTapped(id))
    const press = { onClick: act }
    if (spoken.get(id) !== thing) return press
    return {
      ...press,
      role: 'button',
      tabIndex: 0,
      'aria-label': nameOf(id),
      'aria-pressed': isOn(id),
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        act()
      },
    }
  }
  const classes = (base: string, { part: id }: Label | Shape) =>
    [base, id && 'tap', id && isOn(id) && 'on', id && pick?.off.has(id) && 'off', id && pick?.right.has(id) && 'right'].filter(Boolean).join(' ')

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
      {slide && traces && <Traces strips={traces} from={slide.from} to={slide.to} place={place} />}
      {slide && (
        <div className="w-sliders w-draw-slide">
          <label>
            <span>
              {slide.label}{' '}
              <output>
                {show(slide.from + (slide.to - slide.from) * place, slide.places ?? 0)}
                {slide.unit && ` ${slide.unit}`}
              </output>
            </span>
            <input
              type="range"
              aria-label={slide.label}
              min={0}
              max={1}
              step={0.005}
              value={place}
              onChange={(event) => {
                setPlaying(false)
                setPlace(Number(event.target.value))
              }}
            />
          </label>
          <button
            className="small-button"
            onClick={() => {
              if (!playing && place >= 1) setPlace(0)
              setPlaying(!playing)
            }}
          >
            {playing ? 'Pause' : 'Play'}
          </button>
        </div>
      )}
      {(parts.length > 0 || frames.length > 0) && (
        <div className={pick ? 'w-draw-say short' : 'w-draw-say'} aria-live="polite">
          {say ? (
            <>
              <p className="w-box-name">{say.name}</p>
              <p>{say.say}</p>
            </>
          ) : (
            <p className="w-box-hint">{!pick ? 'Tap a part to see what it is.' : pick.picked.size ? '' : 'Tap your answer in the picture.'}</p>
          )}
        </div>
      )}
    </div>
  )
}
