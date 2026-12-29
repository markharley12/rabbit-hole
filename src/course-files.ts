// A course the PC has just written or changed, on a phone that may hold the
// old files: the service worker serves what the last build listed from its
// cache. Asked with `cache: 'reload'` it goes to the network and keeps what
// comes back (pwa/sw.js), so this puts the course's new files in its place.

import type { Course } from './lesson/types.ts'
import { forgetFetched } from './tools/fetched.ts'
import { forgetFetchedLessons } from './tools/so-far-store.ts'

export async function refreshCourse(course: Course, base: string): Promise<void> {
  const names = [...course.lessons.map((l) => l.id), ...(course.cheatsheet ? ['cheatsheet'] : []), ...(course.facts ? ['facts'] : [])]
  // One that fails is fetched the usual way when it is opened.
  await Promise.allSettled(names.map((name) => fetch(`${base}${name}.json`, { cache: 'reload' })))
  forgetFetched()
  forgetFetchedLessons()
}
