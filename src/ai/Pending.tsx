// The courses in the works: the list on the New course screen, and the ones
// not finished yet at the top of the Courses menu. Nothing shows when there are
// none, or when the server cannot be reached or is too old to have the list.

import type { NewCourseClient, PendingCourse } from './course-client.ts'
import { pendingSummary, pendingText, unfinished } from './pending.ts'
import { usePending } from './use-pending.ts'

/** Whether a tap leads anywhere: to the build, the plan, or the finished course. */
const opens = (course: PendingCourse) => course.buildId !== null || (course.draftId !== null && (course.state === 'ready' || course.state === 'failed'))

export function PendingList({ courses, onOpen }: { courses: PendingCourse[]; onOpen: (course: PendingCourse) => void }) {
  if (courses.length === 0) return null
  return (
    <section className="pending" aria-label="Courses in the works">
      <h2 className="menu-heading">In the works</h2>
      <ul className="menu-list">
        {courses.map((course) => {
          const text = (
            <>
              <span className="course-card-title">{course.update ? `Change to: ${course.title}` : course.title}</span>
              <span className={`course-card-meta pending-${course.state}`}>{pendingText(course)}</span>
            </>
          )
          return (
            <li key={course.id} className="course-card">
              {opens(course) ? (
                <button className="course-card-main" onClick={() => onOpen(course)}>
                  {text}
                </button>
              ) : (
                <div className="course-card-main">{text}</div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** At the top of the Courses menu: what is being made and how long it has left, then a line to all that were. */
export function PendingNow({ onOpen, client }: { onOpen: () => void; client?: Pick<NewCourseClient, 'pending'> }) {
  const courses = usePending(client)
  if (!courses || courses.length === 0) return null
  const over = courses.filter((course) => !unfinished(course))
  return (
    <>
      <PendingList courses={courses.filter(unfinished)} onOpen={onOpen} />
      {over.length > 0 && (
        <button className="text-button review-line" onClick={onOpen}>
          Made or changed for you: {pendingSummary(over)}
        </button>
      )}
    </>
  )
}
