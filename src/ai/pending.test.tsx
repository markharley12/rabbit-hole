import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createCourseClient, parsePending } from './course-client.ts'
import type { PendingCourse } from './course-client.ts'
import { PendingNow } from './Pending.tsx'
import { pendingSummary, pendingText, timeLeft, timeTaken } from './pending.ts'

const course = (value: object) => parsePending({ id: 'n', state: 'waiting', title: 'T', ...value }) as PendingCourse
const json = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response

afterEach(cleanup)

describe('the words', () => {
  it('say how long is left, and own up to a low estimate', () => {
    expect(timeLeft(25, 10)).toBe('About 15 min left')
    expect(timeLeft(25, 31)).toBe('31 min so far, longer than the 25 expected')
    expect(timeLeft(null, 3)).toBe('3 min so far')
    expect(timeLeft(25, null)).toBe('')
    expect(timeTaken(25, 24)).toBe('Took 24 min (25 expected)')
    expect(timeTaken(null, 24)).toBe('Took 24 min')
  })

  it('fit each state', () => {
    expect(pendingText(course({ place: 1, estimate: 25 }))).toBe('Waiting, next in line · about 25 min to write')
    expect(['2', '3', '4', '11', '21'].map((n) => pendingText(course({ place: Number(n) })))).toEqual(
      ['2nd', '3rd', '4th', '11th', '21st'].map((n) => `Waiting, ${n} in line`),
    )
    expect(pendingText(course({ state: 'planning', elapsed: 2 }))).toBe('Being planned · 2 min so far')
    expect(pendingText(course({ state: 'failed', message: 'The course could not be planned.' }))).toBe('The course could not be planned.')
    expect(pendingText(course({ state: 'failed', buildState: 'stopped' }))).toBe('Stopped')
  })

  it('sum up the list', () => {
    expect(pendingSummary([course({}), course({ state: 'writing' }), course({})])).toBe('1 being written, 2 waiting')
    expect(pendingSummary([])).toBe('')
  })
})

describe('the list from the server', () => {
  it('drops what it cannot read, and is null from a server without it', async () => {
    const client = createCourseClient('./api/', async () => json(200, { courses: [{ id: 'a', state: 'waiting', place: 1, buildId: '../x' }, { id: 'b', state: '?' }, 3] }))
    expect(await client.pending()).toMatchObject([{ id: 'a', title: 'New course', place: 1, buildId: null }])
    expect(await createCourseClient('./api/', async () => json(404, {})).pending()).toBeNull()
  })

  it('shows what is being made in the Courses menu, with the rest behind one line, and nothing when it is empty', async () => {
    const onOpen = vi.fn()
    const { rerender } = render(<PendingNow onOpen={onOpen} client={{ pending: async () => [course({ state: 'writing', title: 'Now', buildId: 'b'.repeat(16), estimate: 30, elapsed: 5 }), course({ id: 'm', state: 'done' })] }} />)
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: /^Now.*About 25 min left/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Made or changed for you: 1 done' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
    rerender(<PendingNow onOpen={onOpen} client={{ pending: async () => [] }} />)
    await act(async () => {})
    expect(screen.queryByRole('button')).toBeNull()
  })
})
