import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Drawing } from './Drawing.tsx'
import type { DrawingParams } from './Drawing.tsx'
import { valueAt } from './graph-math.ts'
import type { Stop } from './drawing-math.ts'
import { blockFaces, copies, moved, pathThrough, placeLabel } from './drawing-math.ts'

const drawings = JSON.parse(readFileSync('tools/tests/fixtures/drawings.json', 'utf8')) as Record<string, DrawingParams>

afterEach(cleanup)

describe('drawing geometry', () => {
  it('draws a block back to the right and up', () => {
    const { front, top, side } = blockFaces({ x: 10, y: 50, w: 20, h: 30, d: 10, z: 4 })
    expect(front[0]).toEqual([12, 48])
    expect(top[2]).toEqual([37, 43])
    expect(side[2]).toEqual([37, 73])
  })

  it('repeats a shape in a grid', () => {
    expect(copies({ repeat: { cols: 2, rows: 2, dx: 5, dy: 7 } })).toEqual([[0, 0], [5, 0], [0, 7], [5, 7]])
    expect(copies({})).toEqual([[0, 0]])
  })

  it('joins points straight or smoothly, open or closed', () => {
    expect(pathThrough([[0, 0], [10, 0]])).toBe('M0 0L10 0')
    expect(pathThrough([[0, 0], [10, 0], [0, 5]], false, true)).toBe('M0 0L10 0L0 5Z')
    expect(pathThrough([[0, 0], [6, 0]], true)).toBe('M0 0C1 0 5 0 6 0')
  })

  it('goes straight from stop to stop', () => {
    const thing: { x: number; points: number[][]; stops: Stop[] } = { x: 0, points: [[0, 0], [10, 0]], stops: [{ x: 4 }, { x: 8, points: [[0, 20], [10, 20]] }] }
    expect(moved(thing, 0)).toBe(thing)
    expect(moved(thing, 0.25)).toMatchObject({ x: 2, points: [[0, 0], [10, 0]] })
    expect(moved(thing, 0.75)).toMatchObject({ x: 6, points: [[0, 10], [10, 10]] })
    expect(moved(thing, 1)).toMatchObject({ x: 8, points: [[0, 20], [10, 20]] })
  })

  it('starts a line at the edge of its label', () => {
    expect(placeLabel({ text: 'ab\nabcd', at: [50, 20], to: [50, 90] }).leader).toEqual([[50, 38], [50, 90]])
    expect(placeLabel({ text: 'ab', at: [50, 20], align: 'end' })).toMatchObject({ x: 50 - 13.2, y: 13, h: 14 })
  })
})

describe('Drawing', () => {
  it.each(Object.entries(drawings))('draws %s', (_, params) => {
    render(<Drawing params={params} />)
    expect(screen.getByLabelText(params.alt)).toBeTruthy()
    // Every part shown can be reached once by name.
    for (const part of params.parts ?? []) expect(screen.queryAllByRole('button', { name: part.name }).length).toBeLessThanOrEqual(1)
  })

  it('shows one frame at a time, and what a tapped part is', () => {
    render(<Drawing params={drawings.transistor} />)
    expect(screen.queryByText('Channel')).toBeNull()
    expect(screen.getByText(/No voltage on the gate/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'On' }))
    expect(screen.getByText('Channel')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Gate' }), { key: 'Enter' })
    expect(screen.getByText(/pulls electrons/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Off' }))
    expect(screen.queryByText(/pulls electrons/)).toBeNull()
  })

  it('moves with its slider, and plays to the end', () => {
    const steps: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => steps.push(f))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const { container } = render(<Drawing params={drawings.seafloor} />)
    const rock = () => Number(container.querySelectorAll('.w-draw rect')[4].getAttribute('x'))
    fireEvent.change(screen.getByRole('slider', { name: 'since the rock formed' }), { target: { value: '0.5' } })
    expect([rock(), screen.getByText('3.0 million years').tagName]).toEqual([80, 'OUTPUT'])
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    for (const now of [0, 1000, 9000]) act(() => steps.at(-1)!(now))
    expect(rock()).toBe(20)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(rock()).toBe(140)
    vi.unstubAllGlobals()
  })

  it('moves one marker along every strip with the slider', () => {
    const { container } = render(<Drawing params={drawings.throw} />)
    fireEvent.change(screen.getByRole('slider', { name: 'time' }), { target: { value: '0.5' } })
    expect([...container.querySelectorAll('.w-traces output')].map((o) => o.textContent)).toEqual(['20 m', '0 m/s'])
    fireEvent.change(screen.getByRole('slider', { name: 'time' }), { target: { value: '1' } })
    expect([...container.querySelectorAll('.w-traces output')].map((o) => o.textContent)).toEqual(['0 m', '−20 m/s'])
    expect(new Set([...container.querySelectorAll('.w-traces circle')].map((c) => c.getAttribute('cx')))).toEqual(new Set(['312']))
  })

  it('reads a strip whose slider counts down, and past its ends', () => {
    expect(valueAt([[10, 0], [0, 100]], 2.5)).toBe(75)
    expect(valueAt([[0, 5], [1, 7]], 1.0000001)).toBe(7)
  })
})
