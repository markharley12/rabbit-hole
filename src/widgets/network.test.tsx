import { readFileSync } from 'node:fs'
import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Network } from './Network.tsx'
import type { NetworkParams } from './Network.tsx'
import { costAt, shortest } from './network-math.ts'

const nets = JSON.parse(readFileSync('tools/tests/fixtures/networks.json', 'utf8')) as Record<string, NetworkParams>
afterEach(cleanup)
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const said = () => document.querySelector('.w-net-say')!.textContent

it('finds the cheapest way, not the one with fewest links', () => {
  const { places, links } = nets.roads
  expect(shortest(places, links, 'p', 'c')).toMatchObject({ places: ['p', 'm', 'c'], cost: 30 })
  expect(shortest(places, links, 'p', 'c', new Set(['p-m']))).toMatchObject({ places: ['p', 'h', 'm', 'c'], cost: 30 })
  expect(shortest(places, links, 'p', 'c', new Set(['h-c', 'm-c']))).toBeNull()
})

it('goes round a cut link, says when nothing is left, and mends', () => {
  render(<Network params={nets['leaf-and-spine']} />)
  expect(said()).toContain('4 links: A → Leaf 1 → Spine 1 → Leaf 3 → B')
  tap('Link Leaf 1 to Spine 1')
  expect(said()).toContain('4 links: A → Leaf 1 → Spine 2 → Leaf 3 → B')
  fireEvent.keyDown(screen.getByRole('button', { name: 'Link A to Leaf 1' }), { key: 'Enter' })
  expect(said()).toContain('No way through from A to B')
  tap('Mend every link')
  expect(said()).toContain('Spine 1')
  tap('Spine 1')
  expect(said()).toContain('From Spine 1 to where?')
  tap('Leaf 2')
  expect(said()).toContain('1 link: Spine 1 → Leaf 2')
})

it("writes a link's cost between the boxes, or beside a link too short to hold it", () => {
  const at = (x: number, y: number, name = 'R1') => ({ id: name, name, at: [x, y] as [number, number] })
  expect(costAt(at(50, 60), at(150, 60), '10')).toEqual([100, 60])
  // The gap is what counts, not the centres: a wide box pushes the number away from itself.
  expect(costAt(at(50, 60, 'A long name'), at(200, 60), '10')[0]).toBeGreaterThan(125)
  expect(costAt(at(50, 60), at(100, 60), '10')).toEqual([75, 47])
  expect(costAt(at(100, 60), at(50, 60), '10')).toEqual([75, 47])
  expect(costAt(at(60, 50), at(60, 90), '10')).toEqual([75, 70])
  expect(costAt(at(60, 90), at(60, 50), '10')).toEqual([75, 70])
})
