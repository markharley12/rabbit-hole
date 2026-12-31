// Words for the courses in the works (GET /api/pending) and for how long a
// build takes. Pure, so the list, the Courses menu and the build screen agree.

import { buildStateText } from './course-client.ts'
import type { PendingCourse, PendingState } from './course-client.ts'

/** "About 15 min left" while a build runs; plain about it when the estimate was too low. */
export function timeLeft(estimate: number | null, elapsed: number | null): string {
  if (elapsed === null) return ''
  if (estimate === null) return `${elapsed} min so far`
  const left = Math.round(estimate - elapsed)
  return left > 0 ? `About ${left} min left` : `${elapsed} min so far, longer than the ${estimate} expected`
}

/** "Took 24 min (25 expected)" once it is over. */
export function timeTaken(estimate: number | null, elapsed: number | null): string {
  if (elapsed === null) return ''
  return `Took ${elapsed} min${estimate === null ? '' : ` (${estimate} expected)`}`
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

/** The line under a course's title in the list. */
export function pendingText(course: PendingCourse): string {
  const toBuild = course.estimate === null ? '' : `about ${course.estimate} min to write`
  const parts = {
    writing: [course.buildState ? buildStateText(course.buildState, course.update) : 'Being written', timeLeft(course.estimate, course.elapsed)],
    planning: ['Being planned', timeLeft(null, course.elapsed)],
    waiting: [course.place === null ? 'Waiting' : course.place <= 1 ? 'Waiting, next in line' : `Waiting, ${ordinal(course.place)} in line`, toBuild],
    ready: ['Planned: tap to read the plan and build it', toBuild],
    failed: [course.buildState === 'stopped' ? 'Stopped' : (course.message ?? 'Could not be finished')],
    done: [course.update ? (course.message ?? 'Updated') : 'Ready to read', timeTaken(course.estimate, course.elapsed)],
  }[course.state]
  return parts.filter(Boolean).join(' · ')
}

/** Still to come: being made, or waiting for its turn or for his yes. */
export const unfinished = (course: PendingCourse) => course.state !== 'done' && course.state !== 'failed'

const COUNTS: [PendingState, string][] = [
  ['writing', 'being written'],
  ['planning', 'being planned'],
  ['waiting', 'waiting'],
  ['ready', 'to approve'],
  ['failed', 'failed'],
  ['done', 'done'],
]

/** "1 being written, 2 waiting" for the Courses menu; empty when there is nothing. */
export function pendingSummary(courses: PendingCourse[]): string {
  return COUNTS.map(([state, words]) => [courses.filter((c) => c.state === state).length, words] as const)
    .filter(([n]) => n > 0)
    .map(([n, words]) => `${n} ${words}`)
    .join(', ')
}
