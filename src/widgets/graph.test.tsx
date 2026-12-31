import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Graph } from './Graph.tsx'
import type { GraphParams } from './Graph.tsx'
import { between, compile, powerTicks, show, showPower, ticks, visible } from './graph-math.ts'

const { graphs, formulas } = JSON.parse(readFileSync('tools/tests/fixtures/graphs.json', 'utf8')) as {
  graphs: Record<string, GraphParams>
  formulas: [string, Record<string, number>, number | null][]
}
afterEach(cleanup)

describe('graph formulas', () => {
  it.each(formulas)('%s', (text, env, value) => {
    if (value === null) expect(() => compile(text, Object.keys(env))).toThrow()
    else expect(compile(text, Object.keys(env))(env)).toBeCloseTo(value, 9)
  })
})

describe('graph sums', () => {
  it('puts round numbers on an axis', () => {
    expect(ticks(0, 24, 5)).toEqual([0, 5, 10, 15, 20])
    expect(ticks(-2.2, 2.2, 4)).toEqual([-2, 0, 2])
    expect(ticks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(ticks(1000, 3000, 4)).toEqual([1000, 1500, 2000, 2500, 3000])
  })
  it('writes numbers as a reader would', () => {
    expect([show(12500), show(-0.25), show(2, 1), show(-0.001, 1), show(NaN)]).toEqual(['12,500', '−0.25', '2.0', '0.0', '–'])
  })
  it('writes powers of ten as the amounts they stand for', () => {
    expect([-12, -9.7, -6, -5, 0, 4].map((p) => showPower(p, 'A'))).toEqual(['1 pA', '200 pA', '1 µA', '10 µA', '1 A', '10 kA'])
    expect([showPower(3, ''), showPower(-2.5, ''), showPower(-30, 'A'), showPower(NaN, 'A')]).toEqual(['10³', '3.2 × 10⁻³', '10⁻³⁰ A', '–'])
    expect([powerTicks(-12, -3), powerTicks(-2, 2)]).toEqual([[-12, -9, -6, -3], [-2, -1, 0, 1, 2]])
  })
  it('reads between points, and nothing outside them', () => {
    expect([between([[0, 10], [4, 20]], 1), between([[0, 10], [4, 20]], 4), between([[0, 10], [4, 20]], 0), between([[1, 10], [4, 20]], 0)]).toEqual([12.5, 20, 10, NaN])
  })
  it('cuts a curve at the edge of the picture', () => {
    expect(visible([[0, 0], [1, 2], [2, 0]], 0, 1)).toEqual([[[0, 0], [0.5, 1]], [[1.5, 1], [2, 0]]])
    expect(visible([[0, NaN], [1, 1], [2, 1]], 0, 1)).toEqual([[[1, 1], [2, 1]]])
  })
})

describe('the graph widget', () => {
  it('draws every example, with nothing outside the picture', () => {
    for (const params of Object.values(graphs)) {
      const { container } = render(<Graph params={params} />)
      const lines = [...container.querySelectorAll('polyline')]
      expect(lines.length).toBeGreaterThanOrEqual(params.curves.length)
      for (const line of lines) for (const pair of line.getAttribute('points')!.split(' ')) {
        const [x, y] = pair.split(',').map(Number)
        expect(x >= 40 && x <= 308 && y >= 24 && y <= 172).toBe(true)
      }
      cleanup()
    }
  })
  it('follows its sliders', () => {
    const { container } = render(<Graph params={graphs.cooling} />)
    const shown = () => [...container.querySelectorAll('.w-graph-key output')].map((o) => o.textContent!.trim())
    expect(shown()).toEqual(['62 °C', '20 °C'])
    fireEvent.change(screen.getByRole('slider', { name: /minutes/ }), { target: { value: '0' } })
    fireEvent.change(screen.getByRole('slider', { name: /room/ }), { target: { value: '30' } })
    expect(shown()).toEqual(['90 °C', '30 °C'])
  })
  it('shows amounts on an axis of powers', () => {
    const { container } = render(<Graph params={graphs.leakage} />)
    expect([...container.querySelectorAll('.w-tick')].map((t) => t.textContent)).toEqual(expect.arrayContaining(['1 pA', '1 nA', '1 µA', '1 mA']))
    expect(container.querySelector('.w-graph-key output')!.textContent!.trim()).toBe('100 pA')
  })
  it('works out its read-outs', () => {
    render(<Graph params={graphs.beats} />)
    expect(screen.getByText('swells a second').nextSibling!.textContent).toBe('2.0')
  })
})
