// A lesson's sources: which pages and facts belong to it, the Sources tool in the
// dock, and the same list at the end of the lesson.

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import LessonView from '../lesson/LessonView.tsx'
import { forgetCachedProgress } from '../lesson/progress-store.ts'
import type { Course, FactFile } from '../lesson/types.ts'
import { forgetFetched } from './fetched.ts'
import { formatAsOf, lessonSources, oldestChecked } from './sources.ts'

const DIR = 'content/everything-else/courses/how-a-cpu-runs-a-program'
const read = (name: string) => JSON.parse(readFileSync(`${DIR}/${name}`, 'utf8'))
const file = read('facts.json') as FactFile
const course = read('course.json') as Course

const mount = async (facts: boolean, ok = true) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url.endsWith('facts.json') && !ok ? { ok: false, status: 404, statusText: 'Not Found' } : { ok: true, json: async () => read(url.replace('./', '')) })),
  )
  render(<LessonView course={{ ...course, ...(facts && { facts }) }} lessonId="caches" base="./" onClose={() => {}} onOpenLesson={() => {}} />)
  await screen.findByText('1 of 5')
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  localStorage.clear()
  forgetCachedProgress()
  forgetFetched()
  window.history.replaceState(null, '', '/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('lessonSources', () => {
  it('keeps the pages and facts of one lesson, and only those', () => {
    const groups = lessonSources(file, 'more-cores')
    expect(groups.map((g) => g.source.id)).toEqual(['dis-modern', 'dis-multicore', 'wiki-dvfs', 'uva-amdahl'])
    expect(groups[3].facts.map((f) => f.id)).toEqual(['speedup', 'amdahls-law'])
    expect(lessonSources(file, 'nowhere')).toEqual([])
  })

  it('lists a fact under each page that backs it, and dates the list by its oldest reading', () => {
    const groups = lessonSources(file, 'guessing-at-a-branch')
    expect(groups.filter((g) => g.facts.some((f) => f.id === 'flush-on-a-wrong-guess')).map((g) => g.source.id)).toEqual(['dis-hazards', 'penn-pipelining'])
    expect(oldestChecked(groups)).toBe('2026-12-15')
  })
})

describe('formatAsOf', () => {
  it.each([
    ['2020', '2020'],
    ['2020-12', 'Dec 2020'],
    ['2020-12-28', '28 Dec 2020'],
  ])('%s as %s', (iso, text) => expect(formatAsOf(iso)).toBe(text))
})

describe('on a lesson', () => {
  it('shows each page as a link, with its facts and the date of one that goes out of date', async () => {
    await mount(true)
    fireEvent.click(screen.getByRole('button', { name: 'Sources' }))
    const panel = within(screen.getByRole('dialog', { name: 'Sources' }))
    const link = await panel.findByRole('link', { name: '11.2 Storage Devices' })
    expect(link.getAttribute('href')).toBe('https://diveintosystems.org/book/C11-MemHierarchy/devices.html')
    expect(panel.getByText(/main memory in about 100 ns/).textContent).toContain('as of 2020')
  })

  it('shows them at the end of the lesson too', async () => {
    await mount(true)
    const now = '2026-12-28T10:00:00Z'
    cleanup()
    localStorage.setItem(`rabbit-hole:progress:${course.id}`, JSON.stringify({ format: 1, lessons: { caches: { at: 5, steps: {}, finishedAt: now, openedAt: now } } }))
    forgetCachedProgress()
    render(<LessonView course={{ ...course, facts: true }} lessonId="caches" base="./" onClose={() => {}} onOpenLesson={() => {}} />)
    fireEvent.click(await screen.findByText('Sources for this lesson'))
    expect(await screen.findByRole('link', { name: '11.3 Locality' })).toBeTruthy()
  })

  it('offers no such tool to a course without facts', async () => {
    await mount(false)
    expect(screen.queryByRole('button', { name: 'Sources' })).toBeNull()
  })

  it('says so when they cannot be loaded', async () => {
    await mount(true, false)
    fireEvent.click(screen.getByRole('button', { name: 'Sources' }))
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded (404 Not Found)')
  })
})
