// The app's maps: one per subject, from schema/subjects.json (the validator and
// the server read the same list). A node id belongs to one map only, so an
// address never has to say which map it is on.

import list from '../schema/subjects.json'
import type { Course, CourseIndex } from './lesson/types.ts'
import type { MapDocument } from './map/types.ts'

export interface Subject {
  /** The folder under content/ and the id inside its map.json. */
  id: string
  /** What the switch says. */
  label: string
  /** Whether the server on the PC may make new courses here. */
  make: boolean
}

/** In the switch's order; the app opens on the first. */
export const SUBJECTS: Subject[] = list.subjects

const folder = (field: string) => `./content/${field}/`

/** Where a node's reading files are, ending in a slash. */
export const readingBase = (field: string) => `${folder(field)}resources/`

/** Where a course's own files are, ending in a slash. */
export const courseBase = (course: Course) => `${folder(course.field ?? SUBJECTS[0].id)}courses/${course.id}/`

export async function loadMap(subject: Subject): Promise<MapDocument> {
  const response = await fetch(`${folder(subject.id)}map.json`)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
  const document = (await response.json()) as MapDocument
  if (document.id !== subject.id) throw new Error(`the ${subject.id} map says it is ${document.id}`)
  return document
}

/**
 * A subject's published courses. `no-cache` asks the network first (the service
 * worker also fetches the content indexes network-first), so a course the
 * server has just built and published appears without a new app build.
 */
export async function loadCourses(subject: Subject): Promise<Course[]> {
  const response = await fetch(`${folder(subject.id)}courses/index.json`, { cache: 'no-cache' })
  if (!response.ok) return []
  const index = (await response.json()) as CourseIndex
  return Array.isArray(index.courses) ? index.courses.map((course) => ({ ...course, field: subject.id })) : []
}
