import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Chance } from './Chance.tsx'
import type { ChanceParams } from './Chance.tsx'
import { chances, pickAt } from './chance-math.ts'

const examples = JSON.parse(readFileSync('tools/tests/fixtures/chances.json', 'utf8')) as Record<string, ChanceParams>
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('scales weights to shares, or scores through softmax', () => {
  expect(chances([{ name: 'a', weight: 3 }, { name: 'b', weight: 1 }])).toEqual([0.75, 0.25])
  const [a, b] = chances([{ name: 'a', weight: 1 }, { name: 'b', weight: 0 }], 0.5)
  expect(a / b).toBeCloseTo(Math.exp(2))
  expect(chances([{ name: 'a', weight: 900 }, { name: 'b', weight: 0 }], 0.1)).toEqual([1, 0])
})

it('lands where the shares, end to end, say, and never on a share of nothing', () => {
  expect([0, 0.49, 0.5, 0.99].map((r) => pickAt([0.5, 0, 0.5], r))).toEqual([0, 0, 2, 2])
  expect(pickAt([0.5, 0.5, 0], 1)).toBe(1)
})

it('draws once or many times, keeps the tally, and starts again when the temperature changes', () => {
  vi.spyOn(Math, 'random').mockReturnValue(0)
  render(<Chance params={examples['next-token']} />)
  expect(screen.getByText('Nothing drawn yet.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Draw a token' }))
  expect(screen.getByText('1 drawn. Last: mat')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '100 times' }))
  expect(screen.getByText(/^101 drawn/)).toBeTruthy()
  fireEvent.change(screen.getByRole('slider', { name: 'temperature' }), { target: { value: '0.5' } })
  expect(screen.getByText('Nothing drawn yet.')).toBeTruthy()
})
