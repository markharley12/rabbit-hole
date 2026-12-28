import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BoxDiagram } from './BoxDiagram.tsx'
import type { BoxDiagramParams } from './BoxDiagram.tsx'
import { BOX_H, BOX_W, WIDTH, arrivesBy, layoutDiagram } from './box-diagram-math.ts'

const { cpu, wafer } = JSON.parse(readFileSync('tools/tests/fixtures/box-diagrams.json', 'utf8')) as Record<'cpu' | 'wafer', BoxDiagramParams>

afterEach(cleanup)

describe('layoutDiagram', () => {
  it.each([['cpu', cpu], ['wafer', wafer]])('keeps the %s boxes in the picture, apart, and their names whole', (_, params) => {
    const { boxes, height } = layoutDiagram(params.parts, params.arrows)
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + BOX_W).toBeLessThanOrEqual(WIDTH)
      expect(box.y + BOX_H).toBeLessThanOrEqual(height)
      expect(box.lines.join(' ')).toBe(box.part.name)
      for (const other of boxes) {
        if (other !== box) expect(Math.abs(other.x - box.x) >= BOX_W || Math.abs(other.y - box.y) >= BOX_H).toBe(true)
      }
    }
  })

  it('draws an arrow from the edge of one box to the edge of the other', () => {
    const { boxes, lines } = layoutDiagram(wafer.parts, wafer.arrows)
    const [layer, resist] = boxes
    expect(lines[0]).toMatchObject({ x1: layer.x + BOX_W, y1: layer.y + BOX_H / 2, x2: resist.x, y2: resist.y + BOX_H / 2 })
  })

  it('sets opposite arrows apart', () => {
    const { lines } = layoutDiagram(cpu.parts, cpu.arrows)
    const [there, back] = [lines[4], lines[5]]
    expect(there.arrow).toEqual({ from: 'registers', to: 'alu' })
    expect(Math.abs(there.y1 - back.y1)).toBe(16)
    expect(there.x2).toBeGreaterThan(there.x1)
    expect(back.x2).toBeLessThan(back.x1)
  })

  it('knows the arrow a step arrives by', () => {
    expect(arrivesBy(cpu.steps!, 0)).toBeUndefined()
    expect(arrivesBy(cpu.steps!, 1)).toEqual({ from: 'counter', to: 'memory' })
  })
})

describe('BoxDiagram', () => {
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const lit = () => document.querySelectorAll('.w-box-arrow.lit').length

  it('says what a tapped part does, by finger or by key', () => {
    render(<BoxDiagram params={wafer} />)
    expect(screen.queryByRole('button', { name: 'Go through it' })).toBeNull()
    press('Expose to light')
    expect(screen.getByText(/Light through a mask/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Expose to light' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Test and cut' }), { key: 'Enter' })
    expect(screen.getByText(/tested and cut apart/)).toBeTruthy()
  })

  it('goes through the steps in order, back, and round again', () => {
    render(<BoxDiagram params={cpu} />)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    press('Go through it')
    expect(screen.getByText(/gives the address/)).toBeTruthy()
    expect([screen.getByText('· step 1 of 7') !== null, lit()]).toEqual([true, 0])
    press('Next step')
    expect(screen.getByText('Memory looks up that address.')).toBeTruthy()
    expect(lit()).toBe(1)
    press('Back')
    expect(screen.getByText(/gives the address/)).toBeTruthy()
    for (let i = 0; i < 6; i++) press('Next step')
    expect(screen.getByText(/written back/)).toBeTruthy()
    press('Start again')
    expect(screen.getByText('· step 1 of 7')).toBeTruthy()
  })

  it('keeps its place when a part is tapped on the way', () => {
    render(<BoxDiagram params={cpu} />)
    press('Go through it')
    press('Next step')
    press('ALU')
    expect(screen.getByText(/subtracts and compares/)).toBeTruthy()
    expect(lit()).toBe(0)
    press('Next step')
    expect(screen.getByText('· step 3 of 7')).toBeTruthy()
  })
})
