// The app's one map and the files it is made of, from schema/subjects.json (the
// validator and the server read the same list). One file holds the whole map's
// root and most subjects; a subject with a file of its own (maths) hangs under
// that root. A node id is in one file only, so an address never has to say which.

import list from '../schema/subjects.json'
import type { Course, CourseIndex } from './lesson/types.ts'
import { layoutMap, layoutWhole } from './map/layout.ts'
import type { Layout, Placed } from './map/layout.ts'
import type { MapDocument } from './map/types.ts'

export interface Subject {
  /** The folder under content/ and the id inside its map.json. */
  id: string
  /** The file whose root this one's root hangs under; absent for the whole map. */
  under?: string
  /** Whether the server on the PC may make new courses here. */
  make: boolean
}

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

/** One map file, loaded. */
export interface Part {
  subject: Subject
  document: MapDocument
}

/** The files that loaded as one map. Without the whole map's own file, the first subject alone still works. */
export function joinParts(parts: Part[]): Layout {
  const whole = parts.find((part) => !part.subject.under)
  if (!whole) return layoutMap(parts[0].document.root)
  const { root } = whole.document
  const inside = parts.filter((part) => part.subject.under === whole.subject.id).map((part) => ({ rank: 'Subject', ...part.document.root }))
  return layoutWhole({ ...root, children: [...(root.children ?? []), ...inside] })
}

/** The file a node came from: its courses and reading are in that file's folder. */
export function partOf(node: Placed, parts: Part[]): Part {
  for (let at: Placed | null = node; at; at = at.parent) {
    const id = at.id
    const part = parts.find((p) => p.document.root.id === id)
    if (part) return part
  }
  return parts[0]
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
