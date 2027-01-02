// Bringing another device's progress into this one. Pure. It only ever adds: a lesson finished on
// either is finished, a question solved on either is solved, and nothing done here is undone.

import { addNote } from '../tools/cheat-notes.ts'
import type { Note } from '../tools/cheat-notes.ts'
import type { CourseRecord, LessonRecord, StepRecord } from '../lesson/progress.ts'
import type { ReviewRecord } from '../review/review-record.ts'

const later = (a: string | undefined, b: string | undefined) => (!a ? b : !b ? a : a >= b ? a : b)

/** This device's own, unless only the other one has it solved (or, failing that, shown). */
function mergeStep(here: StepRecord | undefined, there: StepRecord): StepRecord {
  if (!here) return there
  if (here.solved || (!there.solved && (here.revealed || !there.revealed))) return here
  return there
}

function mergeLesson(here: LessonRecord | undefined, there: LessonRecord): LessonRecord {
  if (!here) return there
  const steps = { ...here.steps }
  for (const [id, step] of Object.entries(there.steps)) steps[id] = mergeStep(here.steps[id], step)
  // Where he is: the one that got further.
  const further = here.done !== there.done ? there.done : !here.done && there.at > here.at
  const merged: LessonRecord = { ...(further ? there : here), steps }
  const feedback = here.feedback ?? there.feedback
  if (feedback) merged.feedback = feedback
  return merged
}

export function mergeCourse(here: CourseRecord, there: CourseRecord): CourseRecord {
  const lessons = { ...here.lessons }
  for (const [id, lesson] of Object.entries(there.lessons)) lessons[id] = mergeLesson(here.lessons[id], lesson)
  const merged: CourseRecord = { ...here, lessons }
  // The last lesson opened is the one of whichever device was used last.
  const last = (there.updated ?? '') > (here.updated ?? '') ? (there.lastLesson ?? here.lastLesson) : (here.lastLesson ?? there.lastLesson)
  if (last) merged.lastLesson = last
  const updated = later(here.updated, there.updated)
  if (updated) merged.updated = updated
  return merged
}

/** Each item as it was graded last, wherever that was. */
export function mergeReview(here: ReviewRecord, there: ReviewRecord): ReviewRecord {
  const items = { ...here.items }
  for (const [key, state] of Object.entries(there.items)) {
    if (!items[key] || (state.last ?? '') > (items[key].last ?? '')) items[key] = state
  }
  return { ...here, items }
}

/** His own lines on a cheat sheet: those not here yet, added at the end. */
export function mergeNotes(here: Note[], there: Note[]): Note[] {
  const texts = new Set(here.map((n) => n.text))
  return there.filter((n) => !texts.has(n.text)).reduce((notes, n) => addNote(notes, n.text, n.at), here)
}

/** What the other device has that this one does not: the lessons, ignoring only which was opened last. */
export const addsToCourse = (here: CourseRecord, there: CourseRecord) =>
  Object.entries(there.lessons).some(([id, lesson]) => {
    const mine = here.lessons[id]
    if (!mine || (lesson.done && !mine.done)) return true
    return Object.entries(lesson.steps).some(([step, record]) => record.solved && !mine.steps[step]?.solved)
  })
