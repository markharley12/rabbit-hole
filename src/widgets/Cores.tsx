import { useState } from 'react'
import { begin, ending, lineOf, over, send, step, write } from './cores-math.ts'
import type { Held, Machine, Setup } from './cores-math.ts'
import { show } from './graph-math.ts'

export interface CoresParams extends Setup {
  alt: string
  /** Registers and cells whose last values make an ending. */
  watch?: string[]
  /** How many different endings there are: he hunts for them all. */
  endings?: number
}

const STATE: Record<Held, string> = { M: 'modified', E: 'exclusive', S: 'shared' }

/** Cores that share a memory: he chooses who runs the next instruction, and so finds what the order can do. */
export function Cores({ params }: { params: CoresParams }) {
  const { alt, memory, cores, caches, buffers, watch = [], endings } = params
  const [past, setPast] = useState<[Machine, string][]>(() => [[begin(params), '']])
  const [found, setFound] = useState<string[]>([])
  const [now, said] = past[past.length - 1]
  const lines = [...new Set(memory.map((c) => lineOf(params, c.name)))].map((line) => ({ line, cells: memory.filter((c) => lineOf(params, c.name) === line) }))
  const go = (next: [Machine, string] | null) => {
    if (!next) return
    setPast([...past, next])
    if (watch.length && over(params, next[0])) {
      const last = ending(next[0], watch)
      if (!found.includes(last)) setFound([...found, last])
    }
  }
  const done = over(params, now)
  return (
    <div className="widget-body cores" role="group" aria-label={alt}>
      <div className="w-cores" style={{ gridTemplateColumns: `repeat(${cores.length}, minmax(0, 1fr))` }}>
        {cores.map((core, i) => {
          const waits = now.buffers[i]
          const registers = Object.entries(now.registers[i])
          return (
            <section key={core.name} aria-label={core.name}>
              <h4>{core.name}</h4>
              <ol>
                {core.code.map((op, n) => (
                  <li key={n} aria-current={now.at[i] === n ? 'step' : undefined}>{write(op)}</li>
                ))}
              </ol>
              <p className="w-cores-has">{registers.length ? registers.map(([name, v]) => <span key={name}>{name} = <strong>{show(v)}</strong></span>) : <small>no registers set</small>}</p>
              {buffers && <p className="w-cores-has"><small>buffer</small> {waits.length ? waits.map(([name, v], n) => <span key={n}>{name} = {show(v)}</span>) : <small>empty</small>}</p>}
              {caches && (
                <ul>
                  {lines.map(({ line, cells }) => {
                    const held = now.caches[i][line]
                    return (
                      <li key={line} className={held ? `held-${held}` : undefined}>
                        <strong>{held ?? 'I'}</strong> {held ? cells.map((c) => `${c.name} = ${show(now.value[c.name])}`).join(', ') : cells.map((c) => c.name).join(', ')}
                        <small>{held ? STATE[held] : 'invalid'}</small>
                      </li>
                    )
                  })}
                </ul>
              )}
              <button className="small-button" aria-label={`Step ${core.name}`} disabled={now.at[i] >= core.code.length} onClick={() => go(step(params, now, i))}>{now.at[i] >= core.code.length ? 'Finished' : 'Step'}</button>
              {buffers && <button className="small-button" aria-label={`Send the oldest store of ${core.name}`} disabled={!waits.length} onClick={() => go(send(params, now, i))}>{waits.length ? `Send ${waits[0][0]}` : 'Send'}</button>}
            </section>
          )
        })}
      </div>
      <p className="w-logic-read">
        <span>Memory</span>
        {memory.map((c) => <span key={c.name}>{c.name} = <strong>{show(now.memory[c.name])}</strong></span>)}
        {caches && <span>Trips outside a cache: <strong>{now.trips}</strong></span>}
      </p>
      <p className="w-cores-say" aria-live="polite">{said || 'Choose which core runs its next instruction.'}{done && watch.length > 0 && <strong> All done: {ending(now, watch)}.</strong>}</p>
      <div className="w-cores-do">
        <button className="small-button" disabled={past.length < 2} onClick={() => setPast(past.slice(0, -1))}>Back one</button>
        <button className="small-button" disabled={past.length < 2} onClick={() => setPast(past.slice(0, 1))}>Start again</button>
      </div>
      {watch.length > 0 && (
        <p className="w-box-hint">Endings found{endings ? ` (${found.length} of ${endings})` : ''}: {found.length ? found.join('; ') : 'none yet'}.</p>
      )}
    </div>
  )
}
