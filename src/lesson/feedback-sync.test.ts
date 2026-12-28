// Lesson feedback on the device and on its way to the PC: kept with the
// progress, waiting while the PC is off, marked sent only for the version the
// PC confirmed, and sent again after a change.

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyCourse, markFeedbackSent, MAX_REASON, setReason, setThumb } from './progress.ts'
import { newFeedbackId, pendingFeedback, pendingIn, sendPendingFeedback } from './feedback-sync.ts'
import { forgetCachedProgress, readProgress, writeProgress } from './progress-store.ts'

const T1 = '2026-12-28T10:00:00.000Z'
const T2 = '2026-12-28T10:05:00.000Z'
const ID = 'abcdef0123456789'

const answer = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body }) as Response

beforeEach(() => {
  localStorage.clear()
  forgetCachedProgress()
})

describe('feedback in the progress record', () => {
  it('a thumb alone is enough, and a reason waits for a thumb', () => {
    expect(setReason(emptyCourse(), 'one', 'why', T1)).toEqual(emptyCourse())
    const record = setThumb(emptyCourse(), 'one', 'down', ID, T1)
    expect(record.lessons.one.feedback).toEqual({ id: ID, thumb: 'down', at: T1 })
    expect(pendingIn('c', record)).toEqual([{ id: ID, courseId: 'c', lessonId: 'one', thumb: 'down', at: T1 }])
  })

  it('keeps one id through changes of thumb and reason', () => {
    let record = setThumb(emptyCourse(), 'one', 'up', ID, T1)
    record = setReason(record, 'one', '  Clear steps. ', T2)
    record = setThumb(record, 'one', 'down', 'another-id-000000', T2)
    expect(record.lessons.one.feedback).toEqual({ id: ID, thumb: 'down', reason: '  Clear steps. ', at: T2 })
    expect(pendingIn('c', record)[0].reason).toBe('Clear steps.')
    expect(setReason(record, 'one', 'x'.repeat(MAX_REASON + 50), T2).lessons.one.feedback!.reason).toHaveLength(MAX_REASON)
  })

  it('is sent only for the version the PC confirmed', () => {
    let record = setThumb(emptyCourse(), 'one', 'up', ID, T1)
    record = markFeedbackSent(record, 'one', T1)
    expect(pendingIn('c', record)).toEqual([])
    // Changed after the send: waiting again, and a late answer for the old version does not hide it.
    record = setReason(record, 'one', 'More pictures.', T2)
    expect(markFeedbackSent(record, 'one', T1)).toBe(record)
    expect(pendingIn('c', record)).toHaveLength(1)
  })

  it('makes ids the server takes', () => {
    const a = newFeedbackId()
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(newFeedbackId()).not.toBe(a)
  })
})

describe('sending to the PC', () => {
  const rate = (courseId: string, lessonId: string, thumb: 'up' | 'down', id: string) =>
    writeProgress(courseId, (r) => setThumb(r, lessonId, thumb, id, T1))

  it('sends nothing when nothing waits', async () => {
    const fetcher = vi.fn()
    expect(await sendPendingFeedback('./api/', fetcher as unknown as typeof fetch)).toBe(0)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('posts what waits in every course and marks what the PC kept', async () => {
    rate('first', 'one', 'up', 'aaaaaaaa11111111')
    rate('second', 'two', 'down', 'bbbbbbbb22222222')
    forgetCachedProgress()
    expect(pendingFeedback()).toHaveLength(2)
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const items = (JSON.parse(String(init.body)) as { items: { id: string }[] }).items
      return answer({ saved: items.map((i) => i.id), refused: [] })
    })
    expect(await sendPendingFeedback('./api/', fetcher as unknown as typeof fetch)).toBe(2)
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [url, init] = fetcher.mock.calls[0]
    expect(url).toBe('./api/feedback')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body)).items).toEqual(
      expect.arrayContaining([
        { id: 'aaaaaaaa11111111', courseId: 'first', lessonId: 'one', thumb: 'up', at: T1 },
        { id: 'bbbbbbbb22222222', courseId: 'second', lessonId: 'two', thumb: 'down', at: T1 },
      ]),
    )
    expect(pendingFeedback()).toEqual([])
    // Kept on the device too, not only in memory.
    forgetCachedProgress()
    expect(readProgress('first').lessons.one.feedback!.sent).toBe(T1)
  })

  it('keeps everything waiting while the PC is off or says no', async () => {
    rate('first', 'one', 'up', 'aaaaaaaa11111111')
    const off = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await sendPendingFeedback('./api/', off as unknown as typeof fetch)).toBe(0)
    const notOurs = vi.fn(async () => answer({}, false))
    expect(await sendPendingFeedback('./api/', notOurs as unknown as typeof fetch)).toBe(0)
    expect(pendingFeedback()).toHaveLength(1)
    // The next time, with the PC on, it goes.
    const on = vi.fn(async () => answer({ saved: ['aaaaaaaa11111111'], refused: [] }))
    expect(await sendPendingFeedback('./api/', on as unknown as typeof fetch)).toBe(1)
    expect(pendingFeedback()).toEqual([])
  })

  it('stops resending what the PC refused for good, and leaves what it did not mention', async () => {
    rate('first', 'one', 'up', 'aaaaaaaa11111111')
    rate('first', 'two', 'up', 'cccccccc33333333')
    const fetcher = vi.fn(async () => answer({ saved: [], refused: ['aaaaaaaa11111111'] }))
    expect(await sendPendingFeedback('./api/', fetcher as unknown as typeof fetch)).toBe(1)
    expect(pendingFeedback().map((i) => i.id)).toEqual(['cccccccc33333333'])
  })
})
