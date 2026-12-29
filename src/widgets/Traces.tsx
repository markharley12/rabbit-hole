import { show, valueAt } from './graph-math.ts'
import { WIDTH } from './drawing-math.ts'

export interface Strip {
  name: string
  min: number
  max: number
  unit?: string
  places?: number
  bare?: boolean
  curves: { name: string; tone: string; dash?: boolean; points: [number, number][] }[]
}

const [LEFT, RIGHT, HEIGHT, PAD] = [8, WIDTH - 8, 64, 5]

/** The strips under a moving drawing: what is measured as it moves, with one marker for all of them at the slider's place. */
export function Traces({ strips, from, to, place }: { strips: Strip[]; from: number; to: number; place: number }) {
  const now = from + (to - from) * place
  const x = (at: number) => LEFT + ((at - from) / (to - from)) * (RIGHT - LEFT)
  return (
    <div className="w-traces">
      {strips.map((strip) => {
        const y = (value: number) => HEIGHT - PAD - ((value - strip.min) / (strip.max - strip.min)) * (HEIGHT - 2 * PAD)
        return (
          <figure key={strip.name}>
            <figcaption>{strip.name}</figcaption>
            <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="widget-svg" aria-hidden="true">
              <rect className="w-trace-strip" x={LEFT} y={1} width={RIGHT - LEFT} height={HEIGHT - 2} />
              {strip.min < 0 && strip.max > 0 && <line className="w-trace-zero" x1={LEFT} x2={RIGHT} y1={y(0)} y2={y(0)} />}
              <line className="w-trace-now" x1={x(now)} x2={x(now)} y1={1} y2={HEIGHT - 1} />
              {strip.curves.map((c) => (
                <g key={c.name}>
                  <polyline className={`w-draw w-graph-curve tone-${c.tone}${c.dash ? ' dash' : ''}`} points={c.points.map(([at, value]) => `${x(at)},${y(value)}`).join(' ')} />
                  <circle className={`w-draw strong tone-${c.tone}`} cx={x(now)} cy={y(valueAt(c.points, now))} r={4} />
                </g>
              ))}
            </svg>
            {(strip.curves.length > 1 || !strip.bare) && (
              <ul className="w-graph-key">
                {strip.curves.map((c) => (
                  <li key={c.name}>
                    <svg viewBox="0 0 18 8" width="18" height="8" aria-hidden="true">
                      <line className={`w-draw w-graph-curve tone-${c.tone}${c.dash ? ' dash' : ''}`} x1="0" y1="4" x2="18" y2="4" />
                    </svg>
                    {c.name}{' '}
                    {!strip.bare && (
                      <output>
                        {show(valueAt(c.points, now), strip.places ?? 0)}
                        {strip.unit && ` ${strip.unit}`}
                      </output>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </figure>
        )
      })}
    </div>
  )
}
