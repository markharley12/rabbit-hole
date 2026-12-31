import { useEffect, useState } from 'react'
import { createCourseClient } from './course-client.ts'
import type { NewCourseClient, PendingCourse } from './course-client.ts'

const defaultClient = createCourseClient()

export const PENDING_POLL_MS = 5000

/** The list, asked for again every few seconds while the app is on the screen; null until it is known. Never asked for unless `on`. */
export function usePending(client: Pick<NewCourseClient, 'pending'> = defaultClient, on = true): PendingCourse[] | null {
  const [courses, setCourses] = useState<PendingCourse[] | null>(null)
  useEffect(() => {
    if (!on) return
    let live = true
    const ask = () => {
      if (document.hidden) return
      client
        .pending()
        .then((found) => live && setCourses(found))
        .catch(() => {}) // keep what was last known; the next ask may get through
    }
    ask()
    const timer = setInterval(ask, PENDING_POLL_MS)
    document.addEventListener('visibilitychange', ask)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', ask)
    }
  }, [client, on])
  return courses
}
