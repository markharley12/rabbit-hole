// Lesson feedback (a thumb and maybe a reason, kept in each course's progress
// record) on its way to the PC: POST ./api/feedback (docs/ai-sessions.md
// section 12). With the PC off nothing is lost: what has not been confirmed
// stays waiting on the device and goes the next time the app is opened with
// the PC on. Each item has its own id, so sending one twice counts once.

import { markFeedbackSent } from './progress.ts'
import type { CourseRecord } from './progress.ts'
import { readProgress, writeProgress } from './progress-store.ts'

const PREFIX = 'rabbit-hole:progress:'
const BATCH = 50
const TIMEOUT = 5000
const FEEDBACK_ID = /^[A-Za-z0-9_-]{8,64}$/

export interface FeedbackItem {
  id: string
  courseId: string
  lessonId: string
  thumb: 'up' | 'down'
  reason?: string
  /** Asks for the course to be changed; the PC does each one (`at` tells them apart) once. */
  change?: { text: string; at: string }
  at: string
}

/** The items of one course the PC does not yet hold. */
export function pendingIn(courseId: string, record: CourseRecord): FeedbackItem[] {
  const out: FeedbackItem[] = []
  for (const [lessonId, lesson] of Object.entries(record.lessons)) {
    const feedback = lesson?.feedback
    if (!feedback || feedback.sent === feedback.at || !FEEDBACK_ID.test(feedback.id)) continue
    const item: FeedbackItem = { id: feedback.id, courseId, lessonId, thumb: feedback.thumb, at: feedback.at }
    const reason = feedback.reason?.trim()
    if (reason) item.reason = reason
    if (feedback.change) item.change = feedback.change
    out.push(item)
  }
  return out
}

/** Every course on the device with progress, by the ids in its storage keys. */
function storedCourseIds(): string[] {
  const ids: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(PREFIX)) ids.push(key.slice(PREFIX.length))
    }
  } catch {
    // Storage blocked: nothing was kept, so nothing waits.
  }
  return ids
}

export const pendingFeedback = (): FeedbackItem[] => storedCourseIds().flatMap((id) => pendingIn(id, readProgress(id)))

/** A random id for a new piece of feedback (crypto.randomUUID needs https; this does not). */
export function newFeedbackId(): string {
  const bytes = new Uint8Array(16)
  try {
    crypto.getRandomValues(bytes)
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

const ids = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

let running: Promise<number> | null = null

/**
 * Sends what is waiting, and marks what the PC kept (or will never keep) as
 * sent. Resolves to how many were marked; never throws. A call while one is
 * running waits for that one and then sends again, so a change made meanwhile
 * is not left behind.
 */
export function sendPendingFeedback(base = './api/', fetcher: typeof fetch = (...args) => fetch(...args)): Promise<number> {
  const previous = running ?? Promise.resolve(0)
  const next = previous.then(() => sendOnce(base, fetcher))
  running = next
  next.finally(() => {
    if (running === next) running = null
  })
  return next
}

async function sendOnce(base: string, fetcher: typeof fetch): Promise<number> {
  const waiting = pendingFeedback()
  let marked = 0
  for (let i = 0; i < waiting.length; i += BATCH) {
    const batch = waiting.slice(i, i + BATCH)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT)
    try {
      const response = await fetcher(`${base}feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: batch }),
        signal: controller.signal,
      })
      if (!response.ok) return marked
      const body = (await response.json()) as { saved?: unknown; refused?: unknown } | null
      const done = new Set([...ids(body?.saved), ...ids(body?.refused)])
      for (const item of batch) {
        if (!done.has(item.id)) continue
        writeProgress(item.courseId, (record) => markFeedbackSent(record, item.lessonId, item.at))
        marked++
      }
    } catch {
      // The PC is off or out of reach: it all waits for the next time.
      return marked
    } finally {
      clearTimeout(timer)
    }
  }
  return marked
}
