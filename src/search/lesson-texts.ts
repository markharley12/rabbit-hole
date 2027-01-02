// The files of the lessons he has opened, fetched when he first searches and kept for the visit.

import { useEffect, useState } from 'react'
import type { Course, Lesson } from '../lesson/types.ts'
import type { LessonText } from './lesson-search.ts'

const kept = new Map<string, Lesson>()
/** For tests. */
export const forgetLessonTexts = () => kept.clear()

export interface Texts {
  texts: LessonText[]
  state: 'loading' | 'ready' | 'failed'
}

/** `baseOf` is where a course's files are served, ending in a slash. One that cannot be fetched is left out, and said. */
export function useLessonTexts(wanted: { course: Course; lessonId: string }[], baseOf: (course: Course) => string): Texts {
  const [settled, setSettled] = useState<Omit<Texts, 'texts'>>({ state: 'loading' })
  const urls = wanted.map(({ course, lessonId }) => `${baseOf(course)}${lessonId}.json`)
  const key = urls.join('\n')

  useEffect(() => {
    let live = true
    Promise.allSettled(
      key
        .split('\n')
        .filter((url) => url && !kept.has(url))
        .map(async (url) => {
          const response = await fetch(url)
          if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
          kept.set(url, (await response.json()) as Lesson)
        }),
    ).then((results) => live && setSettled({ state: results.some((r) => r.status === 'rejected') ? 'failed' : 'ready' }))
    return () => {
      live = false
    }
  }, [key])

  const texts = wanted.flatMap(({ course }, i) => {
    const lesson = kept.get(urls[i])
    return lesson ? [{ course, lesson }] : []
  })
  return { texts, ...settled }
}
