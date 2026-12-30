import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Notes } from './Notes.tsx'
import type { NotesParams } from './Notes.tsx'
import { Widget } from './Widget.tsx'
import { QUIET_AFTER, TURN, peak, wave, wholeRatio } from './notes-math.ts'

const examples = JSON.parse(readFileSync('tools/tests/fixtures/notes.json', 'utf8')) as Record<string, NotesParams>

/** A synthesiser that keeps count instead of sounding. */
let live: Set<{ frequency: { value: number } }>
let closed = 0
class FakeContext {
  state = 'running'
  currentTime = 0
  destination = {}
  createPeriodicWave = () => ({})
  createGain = () => ({ gain: { value: 0, setTargetAtTime: () => {} }, connect: () => {} })
  createOscillator = () => {
    const frequency = { value: 0, setTargetAtTime: (hz: number) => (frequency.value = hz) }
    const osc = { frequency, setPeriodicWave: () => {}, connect: (to: unknown) => to, start: () => live.add(osc), stop: () => live.delete(osc) }
    return osc
  }
  close = () => closed++
}
const heard = () => [...live].map((o) => o.frequency.value)
const tap = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  live = new Set()
  closed = 0
  vi.stubGlobal('AudioContext', FakeContext)
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('adds waves up: two tones 4 Hz apart cancel an eighth of a second in, and a chord never leaves the picture', () => {
  const sum = wave([440, 444], 1, 500)
  const height = (from: number, to: number) => Math.max(...sum.filter(([x]) => x >= from && x <= to).map(([, y]) => Math.abs(y)))
  expect(height(0.48, 0.52)).toBeGreaterThan(0.95) // 250 ms: together again
  expect(height(0.245, 0.255)).toBeLessThan(0.1) // 125 ms: opposite
  expect(Math.max(...wave([220, 330, 440], 8, 40).map(([, y]) => Math.abs(y)))).toBeLessThanOrEqual(1)
  expect(peak(1)).toBeCloseTo(1)
})

it('names a ratio of small whole numbers, and does not round a tempered one to it', () => {
  expect([1.5, 440 / 330, 2, 2 ** (7 / 12), 2 ** (4 / 12)].map(wholeRatio)).toEqual(['3 : 2', '4 : 3', '2 : 1', null, null])
})

it('starts and stops notes, says what two make, and follows the slider', () => {
  render(<Notes params={examples.beats} />)
  expect(live.size).toBe(0)
  tap(/^Fixed/)
  tap(/^Moving/)
  expect(heard()).toEqual([440, 444])
  expect(screen.getByText(/4\.0 beats a second/)).toBeTruthy()
  fireEvent.change(screen.getByRole('slider'), { target: { value: '441.5' } })
  expect(heard()).toEqual([440, 441.5])
  tap(/^Fixed/)
  expect(heard()).toEqual([441.5])
  tap('Stop')
  expect(live.size).toBe(0)
})

it('plays a chord, or a tune one note at a time, and the same button stops it', () => {
  render(<Notes params={examples['fifth-or-semitone']} />)
  tap('A and E')
  expect(heard()).toEqual([220, 330])
  expect(screen.getByText(/= 3 : 2/)).toBeTruthy()
  tap('A and E')
  expect(live.size).toBe(0)
  tap('One by one')
  expect(heard()).toEqual([220])
  act(() => vi.advanceTimersByTime(TURN * 1000))
  expect(heard()).toEqual([233.08])
  act(() => vi.advanceTimersByTime(TURN * 1000))
  act(() => vi.advanceTimersByTime(TURN * 1000))
  expect(live.size).toBe(0)
})

it('goes quiet by itself, when another one starts, and when he leaves the screen', () => {
  const { unmount } = render(<><Notes params={examples.beats} /><Notes params={examples['by-ear']} /></>)
  tap('Both')
  tap('Pair X')
  expect(heard()).toEqual([262, 277])
  act(() => vi.advanceTimersByTime(QUIET_AFTER))
  expect(live.size).toBe(0)
  tap('Pair Y')
  unmount()
  expect(closed).toBe(2)
})

it('keeps the numbers back when he is to judge by ear', () => {
  const { container } = render(<Notes params={examples['by-ear']} />)
  tap('Pair Y')
  expect(container.textContent).not.toMatch(/Hz|Ratio|beats/)
})

it('says so where there is no sound to be had', () => {
  vi.stubGlobal('AudioContext', undefined)
  render(<Notes params={examples.beats} />)
  expect(screen.getByText(/can't play sound/)).toBeTruthy()
})

it('sits under any picture that has a sound', () => {
  const chances = JSON.parse(readFileSync('tools/tests/fixtures/chances.json', 'utf8')) as Record<string, Record<string, unknown>>
  render(<Widget widget={{ name: 'chance', params: chances['two-carriers'], sound: { ...examples.beats } }} />)
  expect(screen.getByText('Nothing drawn yet.')).toBeTruthy()
  tap('Both')
  expect(heard()).toEqual([440, 444])
})

it('keeps a note off the keys, holds a tune longer, and lets a hidden slider say its pitch', () => {
  const { beats } = examples
  const notes = [...beats.notes, { id: 'low', name: 'Low', hz: 300, noKey: true }]
  render(<Notes params={{ ...beats, notes, hidden: true, slider: { ...beats.slider!, readout: true }, play: [{ name: 'Slowly', notes: ['low', 'fixed'], inTurn: true, seconds: 2 }] }} />)
  expect(screen.queryByRole('button', { name: 'Low' })).toBeNull()
  expect(screen.getByText('444.0 Hz')).toBeTruthy()
  tap('Slowly')
  act(() => vi.advanceTimersByTime(1900))
  expect(heard()).toEqual([300])
  act(() => vi.advanceTimersByTime(200))
  expect(heard()).toEqual([440])
})
