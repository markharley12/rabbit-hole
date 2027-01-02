// Going on through the whole app: back to his lesson from the home screen, deeper from the end of
// a lesson, and back to a screen he has done by searching for a word on it.

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import App from './App.tsx'
import { forgetCachedProgress, readProgress, writeProgress } from './lesson/progress-store.ts'
import { finishLesson, goTo as goToScreen, openLesson, recordAttempt } from './lesson/progress.ts'
import type { Course, Lesson } from './lesson/types.ts'
import { forgetCachedReview } from './review/review-store.ts'
import { forgetFetchedSheets } from './review/use-review-queue.ts'
import { forgetLessonTexts } from './search/lesson-texts.ts'

const dir = 'content/maths/courses/conditional-probability-and-bayes-rule'
const read = (name: string) => JSON.parse(readFileSync(name, 'utf8'))
const course = read(`${dir}/course.json`) as Course
const first = course.lessons[0]
const lesson = read(`${dir}/${first.id}.json`) as Lesson
const T = new Date().toISOString()
const at = `./${dir}`

let sent: { path: string; body: Record<string, unknown> }[] = []

const serve = (kinds: string[] | null) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const files: Record<string, unknown> = {
        './content/maths/map.json': read('public/content/maths/map.json'),
        './content/maths/courses/index.json': { format: 1, courses: [course] },
        [`${at}/${first.id}.json`]: lesson,
        ...(kinds && { './api/state': { ok: true, kinds }, './api/drafts': { drafts: [] }, './api/session': { sessionId: 's'.repeat(22), draftId: 'a'.repeat(16) } }),
      }
      if (init?.method === 'POST') sent.push({ path: url, body: JSON.parse(init.body as string) })
      return url in files ? { ok: true, status: 200, json: async () => files[url] } : { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) }
    }),
  )

const open = async (hash: string) => {
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Mathematics' })
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}
const finish = () =>
  writeProgress(course.id, (r) =>
    finishLesson(
      lesson.blocks.reduce((acc, b) => (b.type === 'text' ? acc : recordAttempt(acc, lesson.id, b.id, { at: T, values: {}, result: 'correct' })), openLesson(r, lesson.id, T)),
      lesson.id,
      lesson.blocks.length,
      T,
    ),
  )

beforeEach(() => {
  sent = []
  window.location.hash = ''
  localStorage.clear()
  forgetCachedProgress()
  forgetCachedReview()
  forgetFetchedSheets()
  forgetLessonTexts()
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Continue on the home screen', () => {
  it('is not there before a course is begun', async () => {
    serve(null)
    await open('')
    await act(async () => {})
    expect(screen.queryByRole('button', { name: /^(Continue|Next):/ })).toBeNull()
  })

  it('opens the lesson he was on, and the next one once that is done', async () => {
    serve(null)
    writeProgress(course.id, (r) => goToScreen(openLesson(r, first.id, T), first.id, 1, T, lesson.blocks[1].id))
    await open('')
    expect(await screen.findByRole('button', { name: `Continue: ${first.title}` })).toBeTruthy()
    act(() => finish())
    fireEvent.click(await screen.findByRole('button', { name: `Next: ${course.lessons[1].title}` }))
    expect(window.location.hash).toBe(`#${course.nodeId}/learn/${course.id}/${course.lessons[1].id}`)
  })
})

describe('Go deeper from here', () => {
  it('opens the course chat knowing the lesson, and a tap starts it', async () => {
    serve(['ask', 'build-course', 'new-course'])
    finish()
    await open(`${course.nodeId}/learn/${course.id}/${first.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Go deeper from here' }))
    expect(window.location.hash).toBe(`#${course.nodeId}/new-course/${course.id}/${first.id}`)
    expect(await screen.findByText(`Where to from “${first.title}”?`)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'One level further down' }))
    })
    await vi.waitFor(() => expect(sent.some((s) => s.path === './api/turn')).toBe(true))
    const turn = sent.find((s) => s.path === './api/turn')!
    expect(turn.body.text).toContain(`(${course.id}/${first.id}). I want to go one level further down`)
  })

  it('is not there without the PC', async () => {
    serve(null)
    finish()
    await open(`${course.nodeId}/learn/${course.id}/${first.id}`)
    expect(await screen.findByText('Lesson done')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Go deeper from here' })).toBeNull()
  })
})

describe('searching the lessons he has done', () => {
  it('opens a screen in place, without moving him in the lesson', async () => {
    serve(null)
    finish()
    const before = readProgress(course.id)
    await open('15Axx/courses')
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'sensitivity' } })
    expect(await screen.findByRole('heading', { name: /^In lessons you have done \(\d+/ }, { timeout: 4000 })).toBeTruthy()
    const hit = document.querySelector<HTMLButtonElement>('.lesson-hit-main')!
    fireEvent.click(hit)
    expect(hit.getAttribute('aria-expanded')).toBe('true')
    const shown = within(hit.closest('li')!)
    expect(readProgress(course.id)).toBe(before)
    fireEvent.click(shown.getByRole('button', { name: 'Open the lesson' }))
    expect(window.location.hash).toBe(`#${course.nodeId}/learn/${course.id}/${first.id}`)
  })

  it('is not there before he has done any', async () => {
    serve(null)
    await open('15Axx/courses')
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'sensitivity' } })
    await act(async () => {})
    expect(screen.queryByText(/In lessons you have done/)).toBeNull()
  })
})
