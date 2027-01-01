import { useMemo, useState } from 'react'
import { begin, binary, play, requests } from './lookup-math.ts'
import type { Setup } from './lookup-math.ts'

export interface LookupParams extends Setup {
  alt: string
}

/** A cache, a TLB or a branch predictor, asked one request at a time: he says what each will do, then sees it. */
export function Lookup({ params }: { params: LookupParams }) {
  const { alt, tables, keeps, item = 'block' } = params
  const [chosen, setChosen] = useState(0)
  /** What he said of each request so far; null where he only looked. */
  const [said, setSaid] = useState<(boolean | null)[]>([])
  const [ends, setEnds] = useState<Record<string, number>>({})
  const table = tables[chosen]
  const rows = useMemo(() => play(params, table), [params, table])
  const asked = requests(params)
  const at = said.length
  const last = at ? rows[at - 1] : null
  const now = last?.after ?? begin(params, table)
  const blocks = keeps === 'blocks'
  const [good, bad] = blocks ? ['Hit', 'Miss'] : ['Right guess', 'Wrong guess']
  const failed = (upTo: number) => rows.slice(0, upTo).filter((r) => !r.ok).length
  const go = (next: (boolean | null)[]) => {
    setSaid(next)
    if (next.length === rows.length) setEnds({ ...ends, [table.name]: failed(rows.length) })
  }
  const mine = said.flatMap((s, i) => (s === null ? [] : [s === rows[i].ok]))
  const { ways = 1, sets = 1, bits = 2, history = 0 } = table
  const across = blocks ? ways : 1
  const groups = Array.from({ length: now.slots.length / across }, (_, g) => now.slots.slice(g * across, (g + 1) * across))
  // A big table would fill a phone: then only the entries this run uses are shown.
  const used = new Set(rows.map((r) => r.slot))
  const shown = groups.map((_, g) => g).filter((g) => blocks || groups.length <= 8 || used.has(g))
  const count = (n: number) => (blocks ? `${n} ${n === 1 ? 'miss' : 'misses'}` : `${n} wrong`)
  return (
    <div className="widget-body lookup" role="group" aria-label={alt}>
      {tables.length > 1 && (
        <div className="w-draw-frames" role="group" aria-label="Which table">
          {tables.map((t, i) => (
            <button key={t.name} className="small-button" aria-pressed={i === chosen} onClick={() => { setChosen(i); setSaid([]) }}>{t.name}</button>
          ))}
        </div>
      )}
      <ol className="w-lookup-run" aria-label="Requests">
        {asked.map((request, i) => (
          <li key={i} aria-current={i === at ? 'step' : undefined} className={i < at ? (rows[i].ok ? 'good' : 'bad') : undefined}>
            {request}
            <small>{i < at ? (rows[i].ok ? '✓' : '✗') : ' '}</small>
          </li>
        ))}
      </ol>
      <div className={blocks ? 'w-lookup-table' : 'w-lookup-table guesses'}>
        {shown.map((g) => (
          <div key={g} role="group" aria-label={blocks ? (sets > 1 ? `Set ${g}` : 'The table') : `Entry ${g}`}>
            {(sets > 1 || !blocks) && <small>{blocks ? `set ${g}` : `entry ${g}`}</small>}
            {groups[g].map((slot, w) => (
              <span key={w} className={last && last.slot === g * across + w ? (last.ok ? 'good' : 'bad') : undefined}>
                {slot.holds === null ? <small>empty</small> : blocks ? `${item} ${slot.holds}` : <><strong>{binary(slot.holds, bits)}</strong> {slot.holds >= 2 ** (bits - 1) ? 'taken' : 'not taken'}</>}
              </span>
            ))}
          </div>
        ))}
      </div>
      {shown.length < groups.length && <p className="w-box-hint">The other {groups.length - shown.length} of its {groups.length} entries are not used in this run.</p>}
      {history > 0 && <p className="w-box-hint">Last {history === 1 ? 'outcome' : `${history} outcomes`}, newest on the right (1 = taken): <strong>{binary(now.history, history)}</strong></p>}
      <p className="w-lookup-say" aria-live="polite">
        {last ? last.say : blocks ? 'Will the first request hit or miss? Say, then see.' : 'Will the first guess be right or wrong? Say, then see.'}
      </p>
      <div className="w-lookup-do">
        {[true, false].map((yes) => (
          <button key={String(yes)} className="small-button" disabled={at === rows.length} onClick={() => go([...said, yes])}>{yes ? good : bad}</button>
        ))}
      </div>
      <div className="w-lookup-do">
        <button className="small-button" disabled={!at} onClick={() => setSaid(said.slice(0, -1))}>Back one</button>
        <button className="small-button" disabled={!at} onClick={() => setSaid([])}>Start again</button>
        <button className="small-button" disabled={at === rows.length} onClick={() => go([...said, ...Array<null>(rows.length - at).fill(null)])}>To the end</button>
      </div>
      <p className="w-box-hint">
        {count(failed(at))} in {at} of {rows.length}.{mine.length > 0 && ` You called ${mine.filter(Boolean).length} of ${mine.length}.`}
        {tables.length > 1 && Object.keys(ends).length > 0 && ` Whole runs: ${tables.filter((t) => t.name in ends).map((t) => `${t.name}, ${count(ends[t.name])}`).join('; ')}.`}
      </p>
    </div>
  )
}
