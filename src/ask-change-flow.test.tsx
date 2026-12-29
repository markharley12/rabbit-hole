// Asking for a change to a course from its sheet: offered only when the server
// on the PC can do it, and it leads to the list of courses in the works.

import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import App from './App.tsx'

const course = JSON.parse(readFileSync('content/maths/courses/gradient-descent-on-a-bowl/course.json', 'utf8')) as { id: string }
const files: Record<string, unknown> = {
  './content/maths/map.json': JSON.parse(readFileSync('public/content/maths/map.json', 'utf8')),
  './content/maths/courses/index.json': { format: 1, courses: [course] },
}
const posted: unknown[] = []
let refuse: string | null = null

const serve = (kinds: string[]) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === './api/state') return { ok: true, status: 200, json: async () => ({ ok: true, kinds }) }
      if (url === './api/update') {
        posted.push(JSON.parse(init!.body as string))
        return { ok: !refuse, status: refuse ? 409 : 200, json: async () => (refuse ? { error: refuse } : { updateId: 'x' }) }
      }
      return url in files ? { ok: true, status: 200, json: async () => files[url] } : { ok: false, status: 404, json: async () => ({}) }
    }),
  )

const openSheet = async () => {
  render(<App />)
  await screen.findByRole('heading', { level: 1, name: 'Mathematics' })
  await act(async () => {
    window.location.hash = '65Kxx'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  await act(async () => {})
}

beforeEach(() => {
  window.location.hash = ''
  localStorage.clear()
  posted.length = 0
  refuse = null
  vi.stubGlobal('requestAnimationFrame', () => 0)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('asking for a change to a course', () => {
  it('sends what he wrote, and says where it shows', async () => {
    serve(['new-course', 'update-course'])
    await openSheet()
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a change to this course' }))
    const send = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Update the course' })
    expect(send().disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: 'What should be different?' }), { target: { value: ' More pictures. ' } })
    refuse = 'this course is not finished yet'
    fireEvent.click(send())
    await act(async () => {})
    expect(screen.getByRole('alert').textContent).toBe(refuse)
    refuse = null
    fireEvent.click(send())
    await act(async () => {})
    expect(posted.at(-1)).toEqual({ courseId: course.id, text: 'More pictures.' })
    fireEvent.click(screen.getByRole('button', { name: 'See how it is going' }))
    expect(window.location.hash).toBe('#65Kxx/new-course')
  })

  it('is not offered by a server that cannot', async () => {
    serve(['new-course'])
    await openSheet()
    expect(screen.queryByRole('button', { name: 'Ask for a change to this course' })).toBeNull()
  })
})
