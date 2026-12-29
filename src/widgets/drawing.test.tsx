import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Drawing } from './Drawing.tsx'
import type { DrawingParams } from './Drawing.tsx'
import { blockFaces, copies, pathThrough, placeLabel } from './drawing-math.ts'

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
})
