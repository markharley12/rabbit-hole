import { readFileSync } from 'node:fs'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Logic } from './Logic.tsx'
import type { LogicParams } from './Logic.tsx'
import { number, settle, tick } from './logic-math.ts'
import type { Values } from './logic-math.ts'

const circuits = JSON.parse(readFileSync('tools/tests/fixtures/logic.json', 'utf8')) as Record<string, LogicParams>
afterEach(cleanup)

it('adds every pair of 3-bit numbers', () => {
  const { gates, read } = circuits['three-bits']
  for (let a = 0; a < 8; a++)
    for (let b = 0; b < 8; b++) {
      const bits = Object.fromEntries([0, 1, 2].flatMap((k) => [[`a${k}`, !!((a >> k) & 1)], [`b${k}`, !!((b >> k) & 1)]]))
      expect(number(read![2].bits.map((w) => settle(gates, bits)![w]))).toBe(a + b)
    }
})

it('builds a full adder from gates that agrees with counting', () => {
  for (let n = 0; n < 8; n++) {
    const [a, b, c] = [4, 2, 1].map((k) => !!(n & k))
    const v = settle(circuits['full-adder'].gates, { a, b, c })!
    expect(2 * +v.o + +v.s).toBe(+a + +b + +c)
  }
})

it('reads two’s complement, and gives up on a ring that never settles', () => {
  expect([number([true, false, true], true), number([false, true, true], true), number([true, false, true])]).toEqual([-3, 3, 5])
  expect(settle([{ id: 'x', kind: 'not', col: 2, row: 1, in: ['x'] }], {})).toBeNull()
})

it('remembers in a latch', () => {
  render(<Logic params={circuits.latch} />)
  const flip = (name: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name} is`) }))
  const q = () => screen.getByRole('img', { name: /^Q is/ }).getAttribute('aria-label')
  flip('R')
  flip('R')
  expect(q()).toBe('Q is 0')
  flip('S')
  expect(q()).toBe('Q is 1')
  flip('S')
  expect(q()).toBe('Q is 1')
})

it('fills in the truth table as he tries it, and says a gate’s rule', () => {
  const { container } = render(<Logic params={circuits['half-adder']} />)
  const row = () => container.querySelector('tr.now')!.textContent
  const unknown = () => container.querySelectorAll('td.out').length - [...container.querySelectorAll('td.out')].filter((c) => c.textContent !== '?').length
  expect([row(), unknown()]).toEqual(['0000', 6])
  fireEvent.click(screen.getByRole('button', { name: 'A is 0' }))
  fireEvent.keyDown(screen.getByRole('button', { name: 'B is 0' }), { key: ' ' })
  expect([row(), unknown()]).toEqual(['1101', 2])
  fireEvent.click(screen.getByRole('button', { name: 'XOR gate' }))
  expect(screen.getByText(/odd number of inputs/)).toBeTruthy()
})

it('lets a carry crawl, one adder a step', () => {
  render(<Logic params={circuits['crawling-carry']} />)
  const { gates, inputs } = circuits['crawling-carry']
  const start = settle(gates, Object.fromEntries(inputs.map((i) => [i.id, /^a/.test(i.id)])))!
  let now: Values = { ...start, b0: true }
  const sums = [now]
  while (tick(gates, now) !== now) sums.push((now = tick(gates, now)))
  expect(sums).toHaveLength(4)
  const step = screen.getByRole('button', { name: 'Step' })
  expect(step).toHaveProperty('disabled', true)
  fireEvent.click(screen.getAllByRole('button', { name: /^A is/ })[0])
  expect(step).toHaveProperty('disabled', false)
  while (!(step as HTMLButtonElement).disabled) fireEvent.click(step)
  expect(screen.getByText(/^Settled after \d step/)).toBeTruthy()
})
