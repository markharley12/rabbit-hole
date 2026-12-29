// The thumbs at the end of a lesson: a thumb alone is saved with the lesson's
// progress the moment it is tapped, the reason is optional and goes with either
// thumb, and each change asks for a send to the PC.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import LessonView from './LessonView.tsx'
import { pendingIn } from './feedback-sync.ts'
import { markFeedbackSent } from './progress.ts'
import { forgetCachedProgress, readProgress, writeProgress } from './progress-store.ts'
import type { Course, Lesson } from './types.ts'

const course: Course = {
  format: 1,
  id: 'demo',
  nodeId: '15Axx',
  title: 'Demo',
  summary: '',
  written: '2026-12-28',
  sources: [],
  lessons: [{ id: 'one', title: 'One' }],
}

const lesson: Lesson = {
  format: 1,
  id: 'one',
  title: 'One',
  blocks: [{ type: 'text', id: 't1', body: 'Hello.', next: 'Finish the lesson' }],
}

const stored = () => JSON.parse(localStorage.getItem('rabbit-hole:progress:demo') ?? '{}') as { lessons: Record<string, { feedback?: Record<string, string> }> }

const mount = async (send = vi.fn()) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => lesson })))
  render(<LessonView course={course} lessonId="one" base="./" onClose={() => {}} onOpenLesson={() => {}} sendFeedback={send} />)
  return send
}

beforeEach(() => {
  localStorage.clear()
  forgetCachedProgress()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('rating a lesson', () => {
  it('is not offered before the end of the lesson', async () => {
    await mount()
    await screen.findByRole('button', { name: 'Finish the lesson' })
    expect(screen.queryByRole('button', { name: 'Thumbs up' })).toBeNull()
  })

  it('saves a thumb alone at once, with the progress, and asks for a send', async () => {
    const send = await mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the lesson' }))
    expect(screen.getByRole('heading', { name: 'Lesson done' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Why? (optional)' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Thumbs up' }))
    expect(send).toHaveBeenCalledTimes(1)
    const saved = stored().lessons.one
    expect(saved).toMatchObject({ done: true, feedback: { thumb: 'up' } })
    expect(saved.feedback!.id).toMatch(/^[0-9a-f]{32}$/)
    expect(saved.feedback!.sent).toBeUndefined()
    expect(screen.getByRole('button', { name: 'Thumbs up' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('status').textContent).toMatch(/^Saved\./)
  })

  it('takes a reason with either thumb, and keeps one id through every change', async () => {
    const send = await mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the lesson' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thumbs down' }))
    const id = stored().lessons.one.feedback!.id

    const reason = screen.getByRole('textbox', { name: 'Why? (optional)' })
    fireEvent.change(reason, { target: { value: 'The algebra dragged.' } })
    expect(stored().lessons.one.feedback).toMatchObject({ id, thumb: 'down', reason: 'The algebra dragged.' })
    fireEvent.blur(reason)
    expect(send).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Thumbs up' }))
    expect(readProgress('demo').lessons.one.feedback).toMatchObject({ id, thumb: 'up', reason: 'The algebra dragged.' })
    expect(screen.getByRole('button', { name: 'Thumbs down' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('shows what was saved when the end screen is opened again', async () => {
    localStorage.setItem(
      'rabbit-hole:progress:demo',
      JSON.stringify({
        format: 1,
        lessons: { one: { at: 1, done: true, started: '', steps: {}, feedback: { id: 'abcdefgh12345678', thumb: 'down', reason: 'Too long.', at: 'x' } } },
      }),
    )
    await mount()
    await screen.findByRole('heading', { name: 'Lesson done' })
    expect(screen.getByRole('button', { name: 'Thumbs down' }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByRole('textbox', { name: 'Why? (optional)' }) as HTMLTextAreaElement).value).toBe('Too long.')
  })

  it('asks for the course to be changed, once there is a reason, and again only for a new one', async () => {
    const send = await mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the lesson' }))
    fireEvent.click(screen.getByRole('button', { name: 'Thumbs down' }))
    const button = () => screen.queryByRole<HTMLButtonElement>('button', { name: 'Update this course to fix it' })
    expect(button()!.disabled).toBe(true)
    const reason = screen.getByRole('textbox', { name: 'Why? (optional)' })
    fireEvent.change(reason, { target: { value: 'Needs a drawing. ' } })
    send.mockClear()
    fireEvent.click(button()!)
    expect(send).toHaveBeenCalledTimes(1)
    const kept = readProgress('demo').lessons.one.feedback!
    expect(kept.change).toEqual({ text: 'Needs a drawing.', at: kept.at })
    expect(pendingIn('demo', readProgress('demo'))[0].change).toEqual(kept.change)
    expect(button()).toBeNull()
    expect(screen.getByRole('status').textContent).toMatch(/^Asked for\. It goes to your PC the next time/)
    act(() => writeProgress('demo', (r) => markFeedbackSent(r, 'one', kept.at)))
    expect(screen.getByRole('status').textContent).toMatch(/^Asked for\. Your PC will change the course/)
    fireEvent.change(reason, { target: { value: 'Needs two drawings.' } })
    expect(button()!.disabled).toBe(false)
  })

  it('does not offer that when the PC has an older server', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => (url === './api/state' ? { ok: true, kinds: ['ask'] } : lesson) })))
    render(<LessonView course={course} lessonId="one" base="./" onClose={() => {}} onOpenLesson={() => {}} sendFeedback={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish the lesson' }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Thumbs down' }))
    expect(screen.queryByRole('button', { name: 'Update this course to fix it' })).toBeNull()
  })
})
