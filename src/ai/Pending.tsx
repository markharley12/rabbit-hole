// The courses in the works: the list on the New course screen, and the one
// line in the Courses menu that leads to it. Nothing shows when there are
// none, or when the server cannot be reached or is too old to have the list.

import type { NewCourseClient, PendingCourse } from './course-client.ts'
import { pendingSummary, pendingText } from './pending.ts'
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

/** "In the works: 1 being written, 2 waiting", for the Courses menu. */
export function PendingLine({ onOpen, client }: { onOpen: () => void; client?: Pick<NewCourseClient, 'pending'> }) {
  const courses = usePending(client)
  if (!courses || courses.length === 0) return null
  return (
    <button className="text-button review-line" onClick={onOpen}>
      In the works: {pendingSummary(courses)}
    </button>
  )
}
