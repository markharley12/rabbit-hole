// The new-course view against a fake client: no server, no claude.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import NewCourse, { POLL_MS } from './NewCourse.tsx'
import type { Build, Draft, NewCourseClient, PendingCourse } from './course-client.ts'
import type { TurnHandlers, TurnResult } from './client.ts'

const SID = 'S'.repeat(22)
const DID = '0123456789abcdef'
const BID = 'fedcba9876543210'

const brief = {
  title: 'Eigenvalues of a 2x2 matrix',
  courseId: 'eigen-two',
  nodeId: '15Axx',
  nodeName: 'Basic linear algebra',
  lessons: [
    { title: 'What an eigenvector does', summary: 'a direction that only stretches' },
    { title: 'The characteristic polynomial', summary: '' },
    { title: 'Eigenvectors', summary: '' },
  ],
  missingWidgets: ['A matrix acting on a draggable vector.'],
  sources: [{ url: 'https://en.wikipedia.org/wiki/Eigenvalues', note: '' }],
  minutes: 20,
}

const draft = (change: Partial<Draft> = {}): Draft => ({ id: DID, sessionId: SID, title: 'Eigen', state: 'ready', brief, problems: [], build: null, ...change })
const build = (change: Partial<Build> = {}): Build => ({
  id: BID, draftId: DID, courseId: 'eigen-two', title: 'Eigenvalues of a 2x2 matrix', state: 'running', round: 0,
  log: [{ at: 't', text: 'Writing the course' }], problems: [], missingWidgets: [], unread: false, estimate: 20, elapsed: 5,
  update: false, report: '', canUndo: false, undone: false, canRetry: false, ...change,
})

function fakeClient() {
  const state = { drafts: [] as Draft[], draft: null as Draft | null, build: build(), pending: null as PendingCourse[] | null, unreachable: false }
  const replies: { text: string; handlers: TurnHandlers; resolve: (r: TurnResult) => void }[] = []
  const client = {
    available: vi.fn(async () => true),
    createSession: vi.fn(async () => SID),
    turn: vi.fn(
      (_sid: string, text: string, _u: unknown, handlers: TurnHandlers) =>
        new Promise<TurnResult>((resolve) => replies.push({ text, handlers, resolve })),
    ),
    stop: vi.fn(async () => {}),
    transcript: vi.fn(async () => [
      { role: 'user' as const, text: 'eigen things', at: 't' },
      { role: 'assistant' as const, text: 'Here is a brief.', at: 't' },
    ]),
    createCourseChat: vi.fn(async () => ({ sessionId: SID, draftId: DID })),
    draft: vi.fn(async () => state.draft),
    drafts: vi.fn(async () => {
      if (state.unreachable) throw new TypeError('offline')
      return state.drafts
    }),
    startBuild: vi.fn(async () => BID),
    build: vi.fn(async () => state.build),
    builds: vi.fn(async () => []),
    pending: vi.fn(async () => state.pending),
    stopBuild: vi.fn(async () => {}),
    seen: vi.fn(async () => {}),
    askUpdate: vi.fn(async () => {}),
    undoUpdate: vi.fn(async () => {}),
    retryUpdate: vi.fn(async () => {}),
    autoBuild: vi.fn(async (): Promise<boolean | null> => true),
    setAutoBuild: vi.fn(async (on: boolean): Promise<boolean | null> => on),
  } satisfies NewCourseClient
  return { client, state, replies }
}

const flush = () => act(async () => {})

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('the switch for courses from saved chats', () => {
  const open = async (client: NewCourseClient) => {
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={async () => true} client={client} />)
    await flush()
    return screen.queryByRole<HTMLInputElement>('checkbox', { name: 'Build courses from saved chats automatically' })
  }

  it('shows the setting and changes it', async () => {
    const { client } = fakeClient()
    const box = await open(client)
    expect(box?.checked).toBe(true)
    fireEvent.click(box!)
    await flush()
    expect(client.setAutoBuild).toHaveBeenCalledWith(false)
    expect(box?.checked).toBe(false)
    expect(screen.getByText(/waits in the list above/)).toBeTruthy()
  })

  it('goes back when the server refuses', async () => {
    const { client } = fakeClient()
    client.setAutoBuild.mockRejectedValue(new Error('offline'))
    const box = await open(client)
    fireEvent.click(box!)
    await flush()
    expect(box?.checked).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('could not be saved')
  })

  it('is not there with a server that has no such setting', async () => {
    const { client } = fakeClient()
    client.autoBuild.mockResolvedValue(null)
    expect(await open(client)).toBeNull()
  })
})

describe('the new-course view', () => {
  it('starts from one sentence and a box, and sends the first words with the node as a suggestion', async () => {
    const { client, state, replies } = fakeClient()
    render(<NewCourse node={{ id: '15Axx', name: 'Basic linear algebra' }} onClose={() => {}} onOpenCourse={async () => true} client={client} />)
    await flush()
    expect(screen.getByText('Say what you want to learn. A rough idea is enough.')).toBeTruthy()
    expect(screen.getByText('From Basic linear algebra')).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'What you want to learn' }), { target: { value: 'eigen things' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await flush()
    expect(client.createCourseChat).toHaveBeenCalledWith('15Axx')
    expect(replies[0].text).toBe('eigen things')
    expect(screen.getByText('eigen things')).toBeTruthy()

    // The reply ends; the session has written a brief.
    state.draft = draft()
    await act(async () => replies[0].resolve({ text: 'I wrote the brief.' }))
    await flush()
    expect(screen.getByText('Eigenvalues of a 2x2 matrix')).toBeTruthy()
    expect(screen.getByText('On the map: Basic linear algebra (15Axx)')).toBeTruthy()
    expect(screen.getByText(/Missing picture/)).toBeTruthy()
    expect(screen.getByText('About 20 min to write')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'en.wikipedia.org' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Build this' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Keep talking' })).toBeTruthy()
  })

  it('shows a brief’s problems with only Keep talking', async () => {
    const { client, state } = fakeClient()
    state.drafts = [draft({ state: 'problems', problems: ['courseId "x" is taken by a course that exists; choose another.'] })]
    state.draft = state.drafts[0]
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={async () => true} client={client} />)
    await flush()
    expect(screen.getByText('From the whole map')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Continue: Eigen' }))
    await flush()
    expect(screen.getByText('Here is a brief.')).toBeTruthy()
    expect(screen.getByText(/is taken by a course/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Build this' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Keep talking' }))
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Your message' }))
  })

  it('builds, shows progress, and opens the course at the end', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { client, state } = fakeClient()
    state.drafts = [draft()]
    state.draft = draft()
    const onOpenCourse = vi.fn(async () => true)
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={onOpenCourse} client={client} />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Continue: Eigen' }))
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Build this' }))
    await flush()
    expect(client.startBuild).toHaveBeenCalledWith(DID)
    expect(screen.getByText('Writing the course', { selector: 'li' })).toBeTruthy()
    expect(screen.getByText('About 15 min left')).toBeTruthy()

    // Stop needs two taps.
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(client.stopBuild).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Tap again to stop the build' })).toBeTruthy()

    state.build = build({ state: 'done', elapsed: 24, log: [{ at: 't', text: 'Writing lesson 1 of 3' }, { at: 't', text: 'Your course is ready' }] })
    await act(async () => {
      vi.advanceTimersByTime(POLL_MS)
    })
    await flush()
    expect(screen.getByRole('heading', { name: 'Your course is ready' })).toBeTruthy()
    expect(screen.getByText('Took 24 min (20 expected)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open the course' }))
    await flush()
    expect(client.seen).toHaveBeenCalledWith(BID)
    expect(onOpenCourse).toHaveBeenCalledWith('eigen-two')
  })

  it('says what went wrong, and Keep talking goes back to the chat', async () => {
    const { client, state } = fakeClient()
    state.drafts = [draft({ state: 'building', build: { id: BID, state: 'running' } })]
    state.draft = draft({ state: 'failed', build: { id: BID, state: 'failed' } })
    state.build = build({ state: 'failed', problems: ['content/maths/courses/eigen-two/one.json: key 6 does not equal verify (5)'] })
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={async () => true} client={client} />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Continue: Eigen (building)' }))
    await flush()
    expect(screen.getByRole('heading', { name: 'The build did not finish.' })).toBeTruthy()
    expect(screen.getByText(/key 6 does not equal/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Keep talking' }))
    await flush()
    expect(screen.getByText('Here is a brief.')).toBeTruthy()
    expect(screen.getByText('The last build of this brief did not finish.')).toBeTruthy()
  })

  it('says plainly when the server cannot be reached', async () => {
    const { client, state } = fakeClient()
    state.unreachable = true
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={async () => true} client={client} />)
    await flush()
    expect(screen.getByRole('alert').textContent).toMatch(/cannot be reached now/)
  })
})

describe('the courses in the works', () => {
  const course = (change: Partial<PendingCourse>): PendingCourse => ({
    id: 'n', state: 'waiting', title: 'A course', update: false, place: null, message: null, draftId: null, buildId: null, buildState: null,
    courseId: null, estimate: null, elapsed: null, ...change,
  })
  const open = async (client: NewCourseClient, onOpenCourse = async () => true) => {
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={onOpenCourse} client={client} />)
    await flush()
  }

  it('lists them with their state, and only what leads somewhere can be tapped', async () => {
    const { client, state } = fakeClient()
    state.pending = [
      course({ id: 'a', state: 'writing', title: 'Chips', draftId: DID, buildId: BID, buildState: 'checking', estimate: 25, elapsed: 10 }),
      course({ id: 'b', title: 'Rome', place: 1 }),
      course({ id: 'c', title: 'Rust', place: 2 }),
    ]
    state.drafts = [draft({ state: 'building', build: { id: BID, state: 'checking' } })]
    await open(client)
    expect(screen.getByText('Checking the facts against their sources · About 15 min left')).toBeTruthy()
    expect(screen.getByText('Waiting, next in line')).toBeTruthy()
    expect(screen.getByText('Waiting, 2nd in line')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Continue/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Rome/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Chips/ }))
    await flush()
    expect(client.build).toHaveBeenCalledWith(BID)
  })

  it('opens the plan of one that waits for a tap, and a finished course', async () => {
    const { client, state } = fakeClient()
    state.pending = [
      course({ id: 'a', state: 'ready', title: 'Planned one', draftId: DID, estimate: 20 }),
      course({ id: 'b', state: 'done', title: 'Finished one', draftId: DID, buildId: BID, buildState: 'done', courseId: 'eigen-two' }),
    ]
    state.draft = draft()
    const onOpenCourse = vi.fn(async () => true)
    await open(client, onOpenCourse)
    fireEvent.click(screen.getByRole('button', { name: /Finished one/ }))
    await flush()
    expect(client.seen).toHaveBeenCalledWith(BID)
    expect(onOpenCourse).toHaveBeenCalledWith('eigen-two')
    fireEvent.click(screen.getByRole('button', { name: /Planned one/ }))
    await flush()
    expect(screen.getByRole('button', { name: 'Build this' })).toBeTruthy()
  })
})

describe('a change to a course that exists', () => {
  const change = (value: Partial<Build>) =>
    build({ state: 'done', update: true, title: 'Chips', report: 'Lesson 2 has three drawings now.', canUndo: true, ...value })
  const openIt = async (made: Build) => {
    const { client, state } = fakeClient()
    state.build = made
    state.pending = [{ id: 'u', state: made.state === 'done' ? 'done' : 'failed', title: 'Chips', update: true, place: null, message: null, draftId: BID,
      buildId: BID, buildState: made.state, courseId: 'chips', estimate: null, elapsed: 12 }]
    const onOpenCourse = vi.fn(async () => true)
    render(<NewCourse node={null} onClose={() => {}} onOpenCourse={onOpenCourse} client={client} />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: /Change to: Chips/ }))
    await flush()
    return { client, state, onOpenCourse }
  }

  it('says what changed, and puts the old version back after a second tap', async () => {
    const { client, state, onOpenCourse } = await openIt(change({}))
    expect(onOpenCourse).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'What changed' })).toBeTruthy()
    expect(screen.getByText('Lesson 2 has three drawings now.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Put the old version back' }))
    expect(client.undoUpdate).not.toHaveBeenCalled()
    state.build = change({ undone: true, canUndo: false })
    fireEvent.click(screen.getByRole('button', { name: 'Tap again to put the old version back' }))
    await flush()
    expect(client.undoUpdate).toHaveBeenCalledWith(BID)
    expect(screen.getByRole('heading', { name: 'The old version is back' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open the course' }))
    await flush()
    expect(onOpenCourse).toHaveBeenCalledWith('eigen-two')
  })

  it('says why the old version cannot be put back', async () => {
    const { client } = await openIt(change({}))
    client.undoUpdate.mockRejectedValue(new Error('The course has changed since.'))
    fireEvent.click(screen.getByRole('button', { name: 'Put the old version back' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tap again to put the old version back' }))
    await flush()
    expect(screen.getByRole('alert').textContent).toBe('The course has changed since.')
  })

  it('can be tried again when it failed, and says the course is as it was', async () => {
    const { client } = await openIt(change({ state: 'failed', canUndo: false, canRetry: true, problems: ['Nothing was changed. No such picture.'] }))
    expect(screen.getByText('The course is as it was before.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await flush()
    expect(client.retryUpdate).toHaveBeenCalledWith(BID)
    expect(screen.getByText(/Say what you want to learn/)).toBeTruthy()
  })
})
