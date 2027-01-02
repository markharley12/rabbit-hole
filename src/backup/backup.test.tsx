// The copy of a device's progress on the PC: what is sent and when, and bringing another device's
// progress here without losing anything done on this one.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { emptyCourse, finishLesson, goTo, openLesson, recordAttempt, setThumb } from '../lesson/progress.ts'
import type { Attempt, CourseRecord } from '../lesson/progress.ts'
import { forgetCachedProgress, readProgress, writeProgress } from '../lesson/progress-store.ts'
import { forgetCachedReview, readReview, writeReview } from '../review/review-store.ts'
import { loadNotes, saveNotes } from '../tools/cheat-notes.ts'
import { bringHere, copyProgress, deviceLabel, readBackups } from './backup.ts'
import { BackupLines } from './BackupLines.tsx'
import { addsToCourse, mergeCourse, mergeNotes, mergeReview } from './merge.ts'

const T1 = '2027-01-01T10:00:00.000Z'
const T2 = '2027-01-02T10:00:00.000Z'
const right: Attempt = { at: T1, values: {}, result: 'correct' }
const wrong: Attempt = { at: T1, values: {}, result: 'wrong' }

/** A PC that keeps what it is sent. */
function pc(accepts: string[] = ['progress']) {
  const devices = new Map<string, { device: string; label: string; saved: string; entries: Record<string, unknown> }>()
  const posts: Record<string, unknown>[] = []
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => ({ ok: true, json: async () => body }) as Response
    if (url === './api/state') return json({ ok: true, kinds: [], accepts })
    if (url !== './api/progress') return { ok: false, status: 404 } as Response
    if (init?.method !== 'POST') return json({ devices: [...devices.values()] })
    const { device, label, entries } = JSON.parse(init.body as string)
    posts.push(entries)
    devices.set(device, { device, label, saved: T2, entries: { ...devices.get(device)?.entries, ...entries } })
    return json({ saved: Object.keys(entries), refused: [] })
  })
  return { devices, posts, fetcher: fetcher as unknown as typeof fetch }
}

/** As if this were another device: its own storage, empty. */
const newDevice = () => {
  localStorage.clear()
  forgetCachedProgress()
  forgetCachedReview()
}

beforeEach(newDevice)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('merging', () => {
  const lesson = (change: (r: CourseRecord) => CourseRecord) => change(openLesson(emptyCourse(), 'one', T1))

  it('takes a lesson this device does not have, and a finish from either', () => {
    const there = lesson((r) => finishLesson(recordAttempt(r, 'one', 's', right), 'one', 4, T2))
    expect(mergeCourse(emptyCourse(), there).lessons).toEqual(there.lessons)
    const here = lesson((r) => goTo(r, 'one', 1, T1, 's'))
    for (const merged of [mergeCourse(here, there), mergeCourse(there, here)]) {
      expect(merged.lessons.one).toMatchObject({ done: true, at: 4, finished: T2 })
      expect(merged.lessons.one.steps.s.solved).toBe(true)
      expect(merged.updated).toBe(T2)
    }
  })

  it('goes to the screen that got further, keeps what was solved on each, and his thumb', () => {
    const here = lesson((r) => setThumb(recordAttempt(goTo(r, 'one', 1, T1, 'b'), 'one', 'a', right), 'one', 'up', 'id-000000', T1))
    const there = lesson((r) => recordAttempt(recordAttempt(goTo(r, 'one', 3, T1, 'd'), 'one', 'a', wrong), 'one', 'b', right))
    const { one } = mergeCourse(here, there).lessons
    expect([one.at, one.on, one.steps.a.solved, one.steps.b.solved, one.feedback?.thumb]).toEqual([3, 'd', true, true, 'up'])
  })

  it('says whether there is anything to add', () => {
    const less = lesson((r) => r)
    const more = lesson((r) => recordAttempt(r, 'one', 's', right))
    expect(addsToCourse(less, more)).toBe(true)
    expect(addsToCourse(more, less)).toBe(false)
    expect(addsToCourse(more, more)).toBe(false)
  })

  it('takes each review item as last graded, and only his lines that are missing', () => {
    const item = (last: string, rung: number) => ({ rung, due: T2, last, reps: 1, lapses: 0 })
    const merged = mergeReview({ format: 1, items: { a: item(T2, 3), b: item(T1, 1) } }, { format: 1, items: { a: item(T1, 1), b: item(T2, 2), c: item(T1, 0) } })
    expect(Object.fromEntries(Object.entries(merged.items).map(([k, v]) => [k, v.rung]))).toEqual({ a: 3, b: 2, c: 0 })
    const notes = mergeNotes([{ id: 'n1', text: 'same', at: T1 }], [{ id: 'n1', text: 'other', at: T1 }, { id: 'n2', text: 'same', at: T1 }])
    expect(notes.map((n) => [n.id, n.text])).toEqual([['n1', 'same'], ['n2', 'other']])
  })
})

describe('copying to the PC', () => {
  it('sends progress, reviews and notes, then only what has changed', async () => {
    const { posts, fetcher } = pc()
    writeProgress('course-a', (r) => openLesson(r, 'one', T1))
    writeProgress('course-b', (r) => openLesson(r, 'one', T1))
    writeReview((r) => r)
    saveNotes('course-a', [{ id: 'n1', text: 'mine', at: T1 }])
    localStorage.setItem('rabbit-hole:scratch:course-a:one', '{"format":1}')
    localStorage.setItem('another-app', '{"format":1}')
    await copyProgress('./api/', fetcher)
    expect(posts.map((p) => Object.keys(p).sort())).toEqual([['cheatsheet-notes:course-a', 'progress:course-a', 'progress:course-b', 'review']])
    await copyProgress('./api/', fetcher)
    expect(posts).toHaveLength(1)
    writeProgress('course-b', (r) => finishLesson(r, 'one', 3, T2))
    await copyProgress('./api/', fetcher)
    expect(Object.keys(posts[1])).toEqual(['progress:course-b'])
  })

  it('sends nothing to a server that does not take it, or with nothing to send', async () => {
    const old = pc([])
    await copyProgress('./api/', old.fetcher)
    expect(old.fetcher).not.toHaveBeenCalled()
    writeProgress('course-a', (r) => openLesson(r, 'one', T1))
    await copyProgress('./api/', old.fetcher)
    expect(old.posts).toEqual([])
    const off = vi.fn(async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch
    await copyProgress('./api/', off)
    // It waited: the next time the PC answers, it goes.
    const on = pc()
    await copyProgress('./api/', on.fetcher)
    expect(on.posts).toHaveLength(1)
  })

  it('names the device plainly', () => {
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36')).toBe('Android phone')
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64) Chrome/140')).toBe('Linux computer')
  })
})

describe('bringing it to another device', () => {
  const fill = async (fetcher: typeof fetch) => {
    writeProgress('course-a', (r) => finishLesson(openLesson(r, 'one', T1), 'one', 3, T1))
    writeReview((r) => ({ ...r, items: { 'step:course-a:one:s': { rung: 2, due: T2, last: T1, reps: 2, lapses: 0 } } }))
    saveNotes('course-a', [{ id: 'n1', text: 'mine', at: T1 }])
    await copyProgress('./api/', fetcher)
  }

  it('offers only what this device lacks, and adds it', async () => {
    const { fetcher } = pc()
    await fill(fetcher)
    // The same device has nothing to gain from its own copy.
    expect((await readBackups('./api/', fetcher))!.others).toEqual([])
    newDevice()
    writeProgress('course-b', (r) => openLesson(r, 'two', T2))
    const { others } = (await readBackups('./api/', fetcher))!
    expect(others.map((o) => o.courses)).toEqual([1])
    bringHere(others[0])
    expect(readProgress('course-a').lessons.one.done).toBe(true)
    expect(readProgress('course-b').lessons.two).toBeTruthy()
    expect(readReview().items['step:course-a:one:s'].rung).toBe(2)
    // Progress alone also makes reviews due, so the count has to be taken again.
    const counted = readReview()
    bringHere({ entries: { 'progress:course-a': { format: 1, lessons: {} } } })
    expect(readReview()).not.toBe(counted)
    expect(loadNotes('course-a').map((n) => n.text)).toEqual(['mine'])
    expect((await readBackups('./api/', fetcher))!.others).toEqual([])
  })

  it('is one tap on Where I am', async () => {
    const { fetcher } = pc()
    await fill(fetcher)
    newDevice()
    vi.stubGlobal('fetch', fetcher)
    render(<BackupLines now={new Date(T2)} />)
    expect(await screen.findByText(/copied today: further on in 1 course\./)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add its progress to this device' }))
    })
    expect(readProgress('course-a').lessons.one.done).toBe(true)
    expect(await screen.findByText(/^Brought over from/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('shows nothing without the PC', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    const { container } = render(<BackupLines now={new Date(T2)} />)
    await act(async () => {})
    expect(container.textContent).toBe('')
  })
})
