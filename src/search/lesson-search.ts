// Searching the lessons he has done: the screens he has been through, by the words on them.
// Pure. Nothing he has not reached is searched or shown, so a search never gives an answer away.

import { fold } from '../courses.ts'
import type { CourseRecord } from '../lesson/progress.ts'
import { resumeAt } from '../lesson/progress.ts'
import type { Block, Course, Lesson } from '../lesson/types.ts'

export interface LessonText {
  course: Course
  lesson: Lesson
}

export interface ScreenHit {
  course: Course
  lessonId: string
  lessonTitle: string
  block: Block
  title: string
  /** The words around the first match, plain. */
  snippet: string
}

/** The lessons he has opened, as course and lesson id: the files worth fetching. */
export const openedLessons = (courses: Course[], progress: (courseId: string) => CourseRecord): { course: Course; lessonId: string }[] =>
  courses.flatMap((course) => {
    const { lessons } = progress(course.id)
    return course.lessons.filter((l) => lessons[l.id]).map((l) => ({ course, lessonId: l.id }))
  })

/** The screens of a lesson he has been through: all before the one he is on, every question among them answered or shown. */
export function screensDone(lesson: Lesson, record: CourseRecord): Block[] {
  const mine = record.lessons[lesson.id]
  if (!mine) return []
  const reached = mine.done ? lesson.blocks : lesson.blocks.slice(0, resumeAt(mine, lesson.blocks))
  return reached.filter((b) => b.type === 'text' || mine.steps[b.id]?.solved || mine.steps[b.id]?.revealed)
}

/** Lesson Markdown as plain words: for searching and for the line under a result, never for showing in full. */
export function plain(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\\(?:mathsf|mathbf|mathrm|text|operatorname)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:d?frac)\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/[$*_`#{}\\|>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** What a screen says, in the order it is read. */
function words(block: Block): string[] {
  switch (block.type) {
    case 'text':
      return [block.body, block.widget?.caption ?? '']
    case 'step':
      return [...(block.define ?? []).map((d) => `${d.term}: ${d.meaning}`), block.why, block.prompt, block.widget?.caption ?? '', block.solution ?? '']
    case 'choice':
      return [block.why ?? '', block.prompt, block.widget?.caption ?? '', ...block.options.flatMap((o) => [o.text, o.say]), block.solution ?? '']
    case 'order':
      return [block.why ?? '', block.prompt, ...block.items.map((i) => i.text), block.solution ?? '']
    case 'sort':
      return [block.why ?? '', block.prompt, ...block.groups.map((g) => g.name), ...block.items.flatMap((i) => [i.text, i.say]), block.solution ?? '']
  }
}

const SNIPPET = 110

/** The part of a text around the first of these words, cut at spaces. */
export function snippetOf(text: string, query: string[]): string {
  const parts = text.split(' ')
  const at = Math.max(0, parts.findIndex((part) => query.some((q) => fold(part).split(' ').some((w) => w.startsWith(q)))))
  let from = Math.max(0, at - 5)
  // Near the end there is less to show after the match, so show more before it.
  while (from > 0 && parts.slice(from).join(' ').length < SNIPPET) from--
  let out = ''
  let i = from
  while (i < parts.length && (out.length < SNIPPET || i <= at)) out += (out ? ' ' : '') + parts[i++]
  return `${from > 0 ? '…' : ''}${i < parts.length ? `${out.replace(/[.,;:]$/, '')}…` : out}`
}

/**
 * Screens with every word of the query on them, or in their title, or in their lesson's. Those that
 * name or define it come first, then the order the courses and lessons are in.
 */
export function searchLessons(query: string, texts: LessonText[], progress: (courseId: string) => CourseRecord, limit = 20): ScreenHit[] {
  const q = fold(query).split(' ').filter(Boolean)
  if (q.join('').length < 3) return []
  const hits: { hit: ScreenHit; rank: number }[] = []
  const has = (text: string) => {
    const padded = ` ${text}`
    return (word: string) => padded.includes(` ${word}`)
  }
  for (const { course, lesson } of texts) {
    for (const block of screensDone(lesson, progress(course.id))) {
      const title = block.title ?? lesson.title
      const body = plain(words(block).filter(Boolean).join(' '))
      const inTitle = has(fold(plain(title)))
      const inBody = has(fold(body))
      // A word of the query has to be on the screen itself: a lesson's title alone would list all of it.
      if (!q.every((w) => inTitle(w) || inBody(w))) continue
      const terms = has(fold(plain(block.type === 'step' ? (block.define ?? []).map((d) => d.term).join(' ') : '')))
      const rank = q.every(inTitle) || q.every(terms) ? 0 : 1
      hits.push({ rank, hit: { course, lessonId: lesson.id, lessonTitle: lesson.title, block, title: plain(title), snippet: snippetOf(body, q) } })
    }
  }
  return hits
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((h) => h.hit)
}
