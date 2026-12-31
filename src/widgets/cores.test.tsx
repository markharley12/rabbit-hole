import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Cores } from './Cores.tsx'
import type { CoresParams } from './Cores.tsx'
import { begin, ending, over, send, step } from './cores-math.ts'
import type { Machine } from './cores-math.ts'

const fixture = JSON.parse(readFileSync('tools/tests/fixtures/cores.json', 'utf8')) as Record<string, CoresParams>
afterEach(cleanup)

/** Every ending, by trying every order: the same search as the validator's. */
function endings(setup: CoresParams) {
  const key = (m: Machine) => JSON.stringify([m.at, m.registers, m.value, m.buffers])
  const queue = [begin(setup)]
  const seen = new Set(queue.map(key))
  const found = new Set<string>()
  while (queue.length) {
    const m = queue.pop()!
    if (over(setup, m)) found.add(ending(m, setup.watch ?? []))
    for (const next of setup.cores.flatMap((_, i) => [step(setup, m, i), send(setup, m, i)])) {
      if (!next || seen.has(key(next[0]))) continue
      seen.add(key(next[0]))
      queue.push(next[0])
    }
  }
  return [...found].sort()
}

describe('the machine', () => {
  it.each(Object.entries(fixture).filter(([, p]) => p.endings))('ends in as many ways as %s says', (_, params) => {
    expect(endings(params)).toHaveLength(params.endings!)
  })
  it('loses an update when both read first', () => expect(endings(fixture.counter)).toEqual(['x = 1', 'x = 2']))
  it('lets both read 0 only with store buffers', () => {
    expect(endings(fixture['store-buffers'])).toContain('a = 0, b = 0')
    expect(endings({ ...fixture['store-buffers'], buffers: false })).toEqual(['a = 0, b = 1', 'a = 1, b = 0', 'a = 1, b = 1'])
  })
  it('follows the MESI rules', () => {
    const setup: CoresParams = { ...fixture.counter, caches: true }
    const run = (order: number[]) => order.reduce((m, core) => step(setup, m, core)![0], begin(setup))
    expect(run([0]).caches).toEqual([{ x: 'E' }, {}])
    expect(run([0, 0, 0])).toMatchObject({ caches: [{ x: 'M' }, {}], trips: 1, value: { x: 1 }, memory: { x: 0 } })
    expect(run([0, 0, 0, 1])).toMatchObject({ caches: [{ x: 'S' }, { x: 'S' }], trips: 2, memory: { x: 1 } })
    expect(run([0, 0, 0, 1, 1, 1])).toMatchObject({ caches: [{}, { x: 'M' }], trips: 3, value: { x: 2 }, memory: { x: 1 } })
  })
  it('sends a line to and fro when two cells share it', () => {
    const run = (setup: CoresParams) => [0, 1, 0, 1].reduce((m, core) => step(setup, m, core)![0], begin(setup)).trips
    const apart = { ...fixture['false-sharing'], memory: fixture['false-sharing'].memory.map(({ name, value }) => ({ name, value })) }
    expect([run(fixture['false-sharing']), run(apart)]).toEqual([4, 2])
  })
})

describe('the cores widget', () => {
  it('collects endings, and goes back', () => {
    render(<Cores params={fixture.counter} />)
    const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    for (const core of ['0', '1', '0', '1', '0', '1']) tap(`Step Core ${core}`)
    expect(screen.getByText(/Endings found/).textContent).toBe('Endings found (1 of 2): x = 1.')
    expect(screen.getByRole('button', { name: 'Step Core 0' })).toHaveProperty('disabled', true)
    tap('Start again')
    for (const core of ['0', '0', '0', '1', '1', '1']) tap(`Step Core ${core}`)
    expect(screen.getByText(/Endings found/).textContent).toBe('Endings found (2 of 2): x = 1; x = 2.')
    tap('Back one')
    expect(screen.getByRole('button', { name: 'Step Core 1' })).toHaveProperty('disabled', false)
  })
  it('sends a store that waits', () => {
    render(<Cores params={fixture['store-buffers']} />)
    fireEvent.click(screen.getByRole('button', { name: 'Step Core 0' }))
    expect(screen.getByText(/waits in its store buffer/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /oldest store of Core 0/ }))
    expect(screen.getByText(/now every core can see it/)).toBeTruthy()
  })
})
