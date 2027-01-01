import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Lookup } from './Lookup.tsx'
import type { LookupParams } from './Lookup.tsx'
import { play } from './lookup-math.ts'

const fixture = JSON.parse(readFileSync('tools/tests/fixtures/lookup.json', 'utf8')) as Record<string, LookupParams>
afterEach(cleanup)
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('the table', () => {
  it.each(Object.entries(fixture).flatMap(([name, p]) => p.tables.map((t) => [`${name}, ${t.name}`, p, t] as const)))('misses as often as the validator counts: %s', (_, params, table) => {
    expect(play(params, table).filter((r) => !r.ok)).toHaveLength(table.count!)
  })
  it('throws out the block used longest ago, not the oldest', () => {
    const rows = play({ keeps: 'blocks', run: '1 2 1 3 1', tables: [] }, { name: 'x', ways: 2 })
    expect(rows.map((r) => r.ok)).toEqual([false, false, true, false, true])
    expect(rows[3].say).toBe('Block 3 is not in the table: a miss. It replaces block 2, the one used longest ago.')
  })
  it('finds the page an address is in', () => {
    expect(play(fixture['tlb-stride'], { name: 'x', ways: 4 })[1].say).toBe('0x1000 is in page 1, which is not in the table: a miss. It takes an empty place.')
  })
  it('lets two branches share a counter, or not', () => {
    const two: LookupParams = { alt: '', keeps: 'guesses', run: 'AT BN AT BN AT BN', branches: [{ name: 'A', at: 0 }, { name: 'B', at: 2 }], tables: [] }
    const wrong = (entries: number) => play(two, { name: 'x', entries, start: 2 }).filter((r) => !r.ok).length
    expect([wrong(2), wrong(4)]).toEqual([3, 1])
  })
})

describe('the lookup widget', () => {
  it('takes his call, keeps the score and compares whole runs', () => {
    render(<Lookup params={fixture.conflict} />)
    tap('Miss')
    expect(screen.getByText(/Line 0 is not in set 0: a miss/)).toBeTruthy()
    tap('Hit')
    expect(screen.getByText(/2 misses in 2 of 6/).textContent).toContain('You called 1 of 2.')
    tap('Back one')
    expect(screen.getByText(/1 miss in 1 of 6/)).toBeTruthy()
    tap('To the end')
    expect(screen.getByRole('button', { name: 'Hit' })).toHaveProperty('disabled', true)
    tap('2 ways')
    tap('To the end')
    expect(screen.getByText(/Whole runs/).textContent).toContain('1 way, 6 misses; 2 ways, 3 misses.')
  })
  it('shows the counter and the last outcomes of a predictor', () => {
    render(<Lookup params={fixture.history} />)
    tap('1 outcome')
    tap('Wrong guess')
    expect(screen.getByText(/so the guess is not taken. The branch is taken: wrong. The entry goes to 10/)).toBeTruthy()
    expect(screen.getByText(/newest on the right/).textContent).toMatch(/: 1$/)
  })
  it('leaves the entries a run never uses out of a big table', () => {
    render(<Lookup params={{ ...fixture.history, tables: [{ name: 'x', entries: 16, start: 1, history: 1 }] }} />)
    expect(screen.getAllByRole('group', { name: /^Entry/ })).toHaveLength(2)
    expect(screen.getByText(/The other 14 of its 16 entries/)).toBeTruthy()
  })
})
