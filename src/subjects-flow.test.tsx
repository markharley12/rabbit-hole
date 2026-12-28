// Two maps in one app: the switch between them, addresses that land on the
// right one, and courses, search and review that take both together.

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App.tsx'
import { forgetCachedProgress } from './lesson/progress-store.ts'
import type { Course } from './lesson/types.ts'
import { SUBJECTS } from './subjects.ts'

const DIR = 'content/maths/courses/least-squares-to-the-pseudo-inverse'
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as unknown
const maths = read(`${DIR}/course.json`) as Course
const lesson = maths.lessons[0]
// A stand-in on the other map: the same lesson under another course.
const other: Course = { ...maths, id: 'inside-a-processor', nodeId: 'computer-architecture', title: 'Inside a processor', summary: 'How it runs.', lessons: [lesson] }

const files: Record<string, unknown> = {
  './content/maths/map.json': read('public/content/maths/map.json'),
  './content/everything-else/map.json': read('public/content/everything-else/map.json'),
  './content/maths/courses/index.json': { format: 1, courses: [maths] },
  './content/everything-else/courses/index.json': { format: 1, courses: [other] },
  [`./content/everything-else/courses/${other.id}/${lesson.id}.json`]: read(`${DIR}/${lesson.id}.json`),
}

const serve = (missing: string[] = [], kinds: string[] = []) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === './api/state') return { ok: true, json: async () => ({ ok: true, kinds }) }
      return url in files && !missing.includes(url)
        ? { ok: true, json: async () => files[url] }
        : { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }
    }),
  )

const goTo = async (hash: string) => {
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}
const title = (name: string) => screen.findByRole('heading', { level: 1, name }, { timeout: 5000 })
// The trail above can hold a button of the same name.
const press = (name: string) =>
  within(screen.getByRole('group', { name: 'Which map' })).getByRole('button', { name }).getAttribute('aria-pressed')

beforeEach(() => {
  window.location.hash = ''
  localStorage.clear()
  forgetCachedProgress()
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('two maps', () => {
  it('opens on maths and switches to the other and back', async () => {
    serve()
    render(<App />)
    await title('Mathematics')
    expect([press('Maths'), press('Everything else')]).toEqual(['true', 'false'])

    fireEvent.click(screen.getByRole('button', { name: 'Everything else' }))
    await goTo(window.location.hash.slice(1))
    expect(window.location.hash).toBe('#everything-else')
    await title('Everything else')
    expect(press('Everything else')).toBe('true')
    expect(screen.getByText('10 subjects · 222 topics')).toBeTruthy()
    expect(await screen.findByRole('button', { name: '1 course inside' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    // This map is the app's own grouping: no MSC, no TreeQuiz, no non-commercial note.
    expect(screen.getByRole('link', { name: "Rabbit Hole's own grouping" })).toBeTruthy()
    expect(screen.queryByText(/non-commercial/)).toBeNull()
    expect(screen.queryByRole('link', { name: 'TreeQuiz' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Maths' }))
    await goTo(window.location.hash.slice(1))
    await title('Mathematics')
  })

  it('opens an address on its own map, and Home stays on that map', async () => {
    serve()
    window.location.hash = 'computer-architecture'
    render(<App />)
    await title('Computer architecture')
    expect(press('Everything else')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Home: the whole map' }))
    expect(window.location.hash).toBe('#everything-else')
  })

  it('lists and searches the courses of both maps together, and opens a lesson from its own folder', async () => {
    serve()
    window.location.hash = '15Axx/courses'
    render(<App />)
    expect(await screen.findByText('2 in the app')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'wafers' } })
    expect(screen.getByRole('button', { name: /Semiconductor manufacturing/ })).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'processor' } })
    expect(screen.queryByText(maths.title)).toBeNull()

    await goTo(`computer-architecture/learn/${other.id}/${lesson.id}`)
    expect((await screen.findAllByText(lesson.title, {}, { timeout: 5000 })).length).toBeGreaterThan(0)
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url)
    expect(urls).toContain(`./content/everything-else/courses/${other.id}/${lesson.id}.json`)
  })

  it('still works with the maths map alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(['./content/everything-else/map.json'])
    render(<App />)
    await title('Mathematics')
    expect(screen.queryByRole('group', { name: 'Which map' })).toBeNull()
  })

  it('offers to make a course only where the server may put one', async () => {
    expect(SUBJECTS.map((s) => [s.id, s.make])).toEqual([['maths', true], ['everything-else', true]])
    onTestFinished(() => void (SUBJECTS[1].make = true))
    SUBJECTS[1].make = false
    serve([], ['new-course'])
    window.location.hash = 'semiconductor-manufacturing'
    render(<App />)
    await title('Semiconductor manufacturing')
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.queryByRole('button', { name: 'Make a course here' })).toBeNull()
    await goTo('15Bxx')
    if (screen.queryByRole('button', { name: 'Show more' })) fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('button', { name: 'Make a course here' })).toBeTruthy()
    SUBJECTS[1].make = true
    await goTo('semiconductor-manufacturing')
    if (screen.queryByRole('button', { name: 'Show more' })) fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(await screen.findByRole('button', { name: 'Make a course here' })).toBeTruthy()
  })
})
