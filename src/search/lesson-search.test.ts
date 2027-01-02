import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { emptyCourse, finishLesson, goTo, openLesson, recordAttempt, revealAnswer } from '../lesson/progress.ts'
import type { CourseRecord } from '../lesson/progress.ts'
import type { Course, Lesson } from '../lesson/types.ts'
import { openedLessons, plain, screensDone, searchLessons, snippetOf } from './lesson-search.ts'

const dir = 'content/everything-else/courses/how-a-cpu-runs-a-program'
const course = JSON.parse(readFileSync(`${dir}/course.json`, 'utf8')) as Course
const lesson = JSON.parse(readFileSync(`${dir}/pipelining.json`, 'utf8')) as Lesson
const T = '2027-01-02T10:00:00.000Z'
const opened = openLesson(emptyCourse(), lesson.id, T)
const all = (record: CourseRecord) =>
  lesson.blocks.reduce((r, b) => (b.type === 'text' ? r : recordAttempt(r, lesson.id, b.id, { at: T, values: {}, result: 'correct' })), record)
const done = finishLesson(all(opened), lesson.id, lesson.blocks.length, T)
const search = (query: string, record: CourseRecord) => searchLessons(query, [{ course, lesson }], () => record)

describe('what is searched', () => {
  it('is only the lessons he opened, and only the screens he is through with', () => {
    expect(openedLessons([course], () => emptyCourse())).toEqual([])
    expect(openedLessons([course], () => opened).map((o) => o.lessonId)).toEqual(['pipelining'])
    expect(screensDone(lesson, opened)).toEqual([])
    const two = goTo(all(opened), lesson.id, 2, T, lesson.blocks[2].id)
    expect(screensDone(lesson, two).map((b) => b.id)).toEqual(lesson.blocks.slice(0, 2).map((b) => b.id))
    expect(screensDone(lesson, done)).toHaveLength(lesson.blocks.length)
  })

  it('leaves out a question he never answered, such as one put in since', () => {
    const question = lesson.blocks.find((b) => b.type !== 'text')!
    const bare = finishLesson(opened, lesson.id, lesson.blocks.length, T)
    expect(screensDone(lesson, bare)).not.toContain(question)
    expect(screensDone(lesson, revealAnswer(bare, lesson.id, question.id, T))).toContain(question)
  })
})

describe('searching', () => {
  it('finds a word on a screen, and nothing in a lesson not reached', () => {
    const hits = search('pipeline', done)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h) => h.lessonId === 'pipelining' && h.snippet.length < 200)).toBe(true)
    expect(search('pipeline', opened)).toEqual([])
    expect(search('pi', done)).toEqual([])
    expect(search('pipeline zebra', done)).toEqual([])
  })

  it('puts screens named after it, or defining it, before those that mention it', () => {
    const made: Lesson = { format: 1, id: 'pipelining', title: 'L', blocks: [
      { type: 'text', id: 'a', title: 'First', body: 'The cache is mentioned.', next: 'n' },
      { type: 'text', id: 'b', title: 'The cache', body: 'Here it is.', next: 'n' },
    ] }
    expect(searchLessons('cache', [{ course, lesson: made }], () => done).map((h) => h.block.id)).toEqual(['b', 'a'])
  })
})

describe('the line under a result', () => {
  it('is plain words', () => {
    expect(plain('The **best** fit solves $A^\\mathsf{T}A\\,x = \\frac{1}{2}$, see [this](#x).')).toBe('The best fit solves A^TA\\,x = 1/2, see this.'.replace('\\', ''))
  })
  it('shows the match, with an ellipsis where it is cut', () => {
    const text = `${'word '.repeat(60)}needle ${'more '.repeat(60)}`.trim()
    const snippet = snippetOf(text, ['needle'])
    expect(snippet).toContain('needle')
    expect(snippet.startsWith('…') && snippet.endsWith('…')).toBe(true)
    expect(snippetOf('short needle', ['needle'])).toBe('short needle')
  })
})
