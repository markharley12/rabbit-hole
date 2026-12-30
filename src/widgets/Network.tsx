import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { BOX_H, boxWidth, costAt, linkId, shortest } from './network-math.ts'
import type { Link, Place } from './network-math.ts'

export interface NetworkParams {
  alt: string
  height: number
  places: Place[]
  links: Link[]
  from: string
  to: string
  /** What a cost counts: one link and several, such as "link" and "links". */
  unit?: [string, string]
}

const press = (act: () => void) => ({
  role: 'button',
  tabIndex: 0,
  onClick: act,
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    act()
  },
})

/**
 * Places joined by links, to play with: tap two places to see the shortest way between them, and
 * tap a link to cut it (or mend it) and see what the way does then.
 */
export function Network({ params }: { params: NetworkParams }) {
  const { alt, height, places, links, unit = ['link', 'links'] } = params
  const [ends, setEnds] = useState<[string, string | null]>([params.from, params.to])
  const [cut, setCut] = useState<ReadonlySet<string>>(new Set())
  const place = new Map(places.map((p) => [p.id, p]))
  const name = (id: string) => place.get(id)!.name
  const [from, to] = ends
  const way = to === null ? null : shortest(places, links, from, to, cut)

  const pick = (id: string) => setEnds(to === null && id !== from ? [from, id] : [id, null])
  const toggle = (id: string) => {
    const next = new Set(cut)
    if (!next.delete(id)) next.add(id)
    setCut(next)
  }

  return (
    <div className="widget-body network">
      <svg viewBox={`0 0 320 ${height}`} className="widget-svg" role="group" aria-label={alt}>
        {links.map((link) => {
          const id = linkId(link)
          const [[x1, y1], [x2, y2]] = [place.get(link.from)!.at, place.get(link.to)!.at]
          const line = { x1, y1, x2, y2 }
          const [cx, cy] = costAt(place.get(link.from)!, place.get(link.to)!, String(link.cost))
          const state = cut.has(id) ? 'cut' : way?.links.has(id) ? 'on' : ''
          return (
            <g key={id} className={`w-net-link ${state}`} aria-label={`Link ${name(link.from)} to ${name(link.to)}`} aria-pressed={cut.has(id)} {...press(() => toggle(id))}>
              <line {...line} className="w-net-touch" />
              <line {...line} />
              {link.cost !== undefined && (
                <text x={cx} y={cy}>
                  {link.cost}
                </text>
              )}
            </g>
          )
        })}
        {places.map((p) => {
          const w = boxWidth(p.name)
          const on = p.id === from || p.id === to
          return (
            <g key={p.id} className={`w-net-place tone-${p.tone ?? 'grey'} ${on ? 'end' : way?.places.includes(p.id) ? 'on' : ''}`} aria-label={p.name} aria-pressed={on} {...press(() => pick(p.id))}>
              <rect x={p.at[0] - w / 2} y={p.at[1] - BOX_H / 2} width={w} height={BOX_H} rx={6} />
              <text x={p.at[0]} y={p.at[1]}>
                {p.name}
              </text>
            </g>
          )
        })}
      </svg>
      <div className="w-net-say" aria-live="polite">
        {to === null ? (
          <p>From {name(from)} to where? Tap another place.</p>
        ) : way ? (
          <p>
            <strong>
              {way.cost.toLocaleString('en-GB')} {way.cost === 1 ? unit[0] : unit[1]}
            </strong>
            : {way.places.map(name).join(' → ')}
          </p>
        ) : (
          <p>
            <strong>No way through</strong> from {name(from)} to {name(to)}.
          </p>
        )}
        <p className="w-box-hint">Tap two places for the shortest way. Tap a link to cut it or mend it.</p>
      </div>
      {cut.size > 0 && (
        <button className="small-button" onClick={() => setCut(new Set())}>
          Mend every link
        </button>
      )}
    </div>
  )
}
