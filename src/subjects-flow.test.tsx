// One map made of two files: maths is a bubble beside the other subjects, every
// old address still lands, and each course is read from its own file's folder.

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi, onTestFinished } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
const title = (name: string) => screen.findByRole('heading', { level: 1, name })
const trail = () =>
  within(screen.getByRole('navigation', { name: 'Where you are' })).getAllByRole('listitem').map((li) => li.textContent)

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

describe('one map', () => {
  it('opens on every subject, with maths as one of them and no switch', async () => {
    serve()
    render(<App />)
    await title('Everything')
    expect(screen.getByText('11 subjects · 8,870 topics')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Which map' })).toBeNull()
    expect(await screen.findByRole('button', { name: '2 courses inside' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    // The whole map credits both files it is made of.
    expect(screen.getByRole('link', { name: "Rabbit Hole's own grouping" })).toBeTruthy()
    expect(screen.getByRole('link', { name: /MSC2020/ })).toBeTruthy()
    expect(screen.getByText(/non-commercial/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /^Mathematics/ }))
    await goTo(window.location.hash.slice(1))
    expect(window.location.hash).toBe('#mathematics')
    await title('Mathematics')
    expect(screen.getByText('5 branches · 4,810 topics')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    // Its own source is credited on maths too, and the other's is not.
    expect(screen.getByRole('link', { name: /MSC2020/ })).toBeTruthy()
    expect(screen.queryByRole('link', { name: "Rabbit Hole's own grouping" })).toBeNull()
  })

  it.each([
    ['mathematics', 'Mathematics', ['Everything', 'Mathematics']],
    ['everything-else', 'Everything', ['Everything']],
    ['computer-architecture', 'Computer architecture', ['Everything', 'Computing', 'Computer architecture']],
    ['15-XX', 'Linear and multilinear algebra; matrix theory', ['Everything', 'Mathematics', 'Algebra and number theory', 'Rings, fields and algebras', 'Linear and multilinear algebra; matrix theory']],
  ])('opens the address #%s from before the maps were one', async (hash, name, path) => {
    serve()
    window.location.hash = hash
    render(<App />)
    await title(name)
    expect(trail()).toEqual(path)
    fireEvent.click(screen.getByRole('button', { name: 'Home: the whole map' }))
    expect([hash, 'everything-else']).toContain(window.location.hash.slice(1))
  })

  it('opens a section of a subject outside maths, with its topics and its published categories', async () => {
    serve()
    window.location.hash = 'pipelining'
    render(<App />)
    await title('Pipelining')
    expect(trail()).toEqual(['Everything', 'Computing', 'Computer architecture', 'Pipelining'])
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByText('Forwarding and stalls')).toBeTruthy()
    expect(screen.getByText(/Pipeline computing \(ACM CCS\)/)).toBeTruthy()
    await goTo('operating-systems')
    expect(screen.getByRole('link', { name: 'Operating systems' }).getAttribute('href')).toBe('https://linked.data.gov.au/def/anzsrc-for/2020/460610')
  })

  it('opens an old lesson address with the progress and the review dates saved before', async () => {
    const record = { format: 1, lessons: { [lesson.id]: { at: 1, done: false, started: '2026-12-01T10:00:00.000Z', steps: {} } } }
    localStorage.setItem(`rabbit-hole:progress:${maths.id}`, JSON.stringify(record))
    localStorage.setItem('rabbit-hole:review', '{"kept":"as it was"}')
    serve()
    window.location.hash = maths.nodeId
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Continue lesson 1' })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(`rabbit-hole:progress:${maths.id}`)!)).toEqual(record)
    expect(localStorage.getItem('rabbit-hole:review')).toBe('{"kept":"as it was"}')
    await goTo(`${maths.nodeId}/learn/${maths.id}/${lesson.id}`)
    expect((await screen.findAllByText(lesson.title)).length).toBeGreaterThan(0)
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toContain(`./content/maths/courses/${maths.id}/${lesson.id}.json`)
  })

  it('opens a lesson at the address it had before its course moved to a section, with its progress', async () => {
    const moved: Course = { ...other, nodeId: 'pipelining' }
    files['./content/everything-else/courses/index.json'] = { format: 1, courses: [moved] }
    onTestFinished(() => void (files['./content/everything-else/courses/index.json'] = { format: 1, courses: [other] }))
    const record = { format: 1, lessons: { [lesson.id]: { at: 1, done: false, started: '2026-12-01T10:00:00.000Z', steps: {} } } }
    localStorage.setItem(`rabbit-hole:progress:${moved.id}`, JSON.stringify(record))
    serve()
    window.location.hash = `computer-architecture/learn/${moved.id}/${lesson.id}`
    render(<App />)
    expect((await screen.findAllByText(lesson.title)).length).toBeGreaterThan(0)
    await waitFor(() => expect(window.location.hash).toBe(`#pipelining/learn/${moved.id}/${lesson.id}`))
    await goTo('pipelining')
    await title('Pipelining')
    expect(await screen.findByRole('button', { name: 'Continue lesson 1' })).toBeTruthy()
    // The area it was on still counts it.
    await goTo('computer-architecture')
    expect(await screen.findByRole('button', { name: '1 course inside' })).toBeTruthy()
  })

  it('counts the courses in the sections of an area that has courses of its own', async () => {
    const index = './content/everything-else/courses/index.json'
    const on = (id: string, nodeId: string): Course => ({ ...other, id, nodeId, title: id })
    onTestFinished(() => void (files[index] = { format: 1, courses: [other] }))
    for (const [own, total] of [[1, 3], [2, 4]]) {
      files[index] = { format: 1, courses: [...[on('a', 'computer-architecture'), on('b', 'computer-architecture')].slice(0, own), on('c', 'pipelining'), on('d', 'caches')] }
      serve()
      window.location.hash = 'computer-architecture'
      render(<App />)
      fireEvent.click(await screen.findByRole('button', { name: `${total} courses inside` }))
      expect(screen.getByText(new RegExp(`${own} on all of it, and 2 on its sections`))).toBeTruthy()
      expect(screen.getAllByRole('button', { name: 'Start course' })).toHaveLength(own)
      cleanup()
    }
  })

  it('lists and searches every course together, and opens a lesson from its own folder', async () => {
    serve()
    window.location.hash = '15Axx/courses'
    render(<App />)
    expect(await screen.findByText('2 in the app')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'wafers' } })
    expect(screen.getByRole('button', { name: /Silicon wafers/ })).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'processor' } })
    expect(screen.queryByText(maths.title)).toBeNull()

    await goTo(`computer-architecture/learn/${other.id}/${lesson.id}`)
    expect((await screen.findAllByText(lesson.title)).length).toBeGreaterThan(0)
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url)
    expect(urls).toContain(`./content/everything-else/courses/${other.id}/${lesson.id}.json`)
  })

  it('still works with the maths file alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(['./content/everything-else/map.json'])
    render(<App />)
    await title('Mathematics')
    expect(trail()).toEqual(['Mathematics'])
  })

  it('still works with the maths file missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    serve(['./content/maths/map.json'])
    render(<App />)
    await title('Everything')
    expect(screen.getByText('10 subjects · 4,060 topics')).toBeTruthy()
  })

  it('offers to make a course only where the server may put one', async () => {
    expect(SUBJECTS.map((s) => [s.id, s.under, s.make])).toEqual([['maths', 'everything-else', true], ['everything-else', undefined, true]])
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
