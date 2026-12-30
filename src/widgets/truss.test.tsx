import { readFileSync } from 'node:fs'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Truss } from './Truss.tsx'
import type { TrussParams } from './Truss.tsx'
import { forces, solve } from './truss-math.ts'

const trusses = JSON.parse(readFileSync('tools/tests/fixtures/trusses.json', 'utf8')) as Record<string, TrussParams>
afterEach(cleanup)

it('works out the forces done by hand: a 3-4-5 rafter', () => {
  const { joints, bars } = trusses.triangle
  const f = forces(joints, bars, 'A', 'B', 'C', 6)!
  expect([f.pin, f.roller, ...f.bars].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([3, 3, 4, -5, -5])
  expect(forces(joints, bars.slice(1), 'A', 'B', 'C', 6)).toBeNull()
  expect(solve([[1, 1], [2, 2]], [1, 2])).toBeNull()
})

it('balances every joint wherever the load is', () => {
  const { joints, bars, load } = trusses.warren
  for (const at of load.joints) {
    const f = forces(joints, bars, 'A', 'E', at, 10)!
    expect(f.pin + f.roller).toBeCloseTo(10)
    for (const j of joints) {
      let [x, y] = [0, j.id === at ? 10 : j.id === 'A' ? -f.pin : j.id === 'E' ? -f.roller : 0]
      bars.forEach((bar, i) => {
        if (!bar.includes(j.id)) return
        const other = joints.find((o) => o.id === bar[bar[0] === j.id ? 1 : 0])!
        const long = Math.hypot(other.at[0] - j.at[0], other.at[1] - j.at[1])
        x += (f.bars[i] * (other.at[0] - j.at[0])) / long
        y += (f.bars[i] * (other.at[1] - j.at[1])) / long
      })
      expect([Math.abs(x) < 1e-9, Math.abs(y) < 1e-9]).toEqual([true, true])
    }
  }
})

it('moves the load to a tapped joint and reads a tapped bar', () => {
  const { container } = render(<Truss params={trusses.warren} />)
  const said = () => container.querySelector('.w-net-say strong')?.textContent
  // By cutting the truss through the bar: 5 kN each side of a load in the middle, then 2.5 kN from the far support.
  fireEvent.click(screen.getByRole('button', { name: 'Bar B to G' }))
  expect(said()).toBe('pushed with 5.8 kN')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Load on B' }), { key: 'Enter' })
  expect(said()).toBe('pulled with 2.9 kN')
  fireEvent.click(screen.getByRole('button', { name: 'Bar G to C' }))
  expect(said()).toBe('pushed with 2.9 kN')
})
