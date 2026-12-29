// What the Ask tutor is told about where Mark is: the context block the app
// sends when a chat begins (docs/ai-sessions.md section 4), and the short
// update sent with a later message when the step has moved on since. Pure:
// the server validates all of it again (server/rabbit_server.py).

import type { Attempt, StepRecord } from '../lesson/progress.ts'
import { CHOICE_REVEAL_AFTER } from '../lesson/choice.ts'
import { ORDER_REVEAL_AFTER } from '../lesson/order.ts'
import { SORT_REVEAL_AFTER } from '../lesson/sort.ts'
import { canShowAnswer, canShowAnswerAfterTries } from '../lesson/reveal.ts'
import type { Block, Course, Lesson } from '../lesson/types.ts'

/** Attempts sent with the context: the most recent ones. */
export const LOG_SENT = 5
/** The server refuses longer typed values. */
const MAX_VALUE = 500

export interface SentAttempt {
  at: string
  values: Record<string, string>
  result: Attempt['result']
  slip?: string
}

export interface AskContext {
  courseId: string
  courseTitle: string
  nodeId: string
  nodeName?: string
  lessonId: string
  lessonTitle: string
  /** Zero-based, as the server expects; it says "lesson 3 of 5". */
  lessonIndex: number
  lessonCount: number
  screenIndex: number
  screenCount: number
  /**
   * The screen, verbatim: a step (its key included), a text screen, a quiz question (its
   * options' `correct` flags included) or an ordering puzzle (its items in the correct order).
   * The tutor is told not to reveal any of those until canReveal.
   */
  block: Block
  record: { attempts: number; hints: number; solved: boolean; revealed: boolean; log: SentAttempt[] }
  /** What is typed but not yet checked. */
  draft: Record<string, string>
  /** The app's own "Show the answer" rule is met. */
  canReveal: boolean
}

export interface ContextInput {
  course: Course
  lesson: Lesson
  /** The screen's index in the lesson. */
  at: number
  /** The step's record from progress, if he has touched it. */
  record: StepRecord | undefined
  nodeName?: string
}

const trimValues = (values: Record<string, string> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(values ?? {}).map(([name, text]) => [name, String(text).slice(0, MAX_VALUE)]))

/**
 * What he typed or picked, as the tutor should see it. A quiz's values are `{picked, seed}` and a
 * puzzle's `{order, seed}` (src/lesson/types.ts): the tutor gets the picked option ids or the
 * current order, never the shuffle seed, which means nothing to it.
 */
export function blockValues(block: Block | undefined, values: Record<string, string> | undefined): Record<string, string> {
  if (block?.type === 'choice') return trimValues(values?.picked !== undefined ? { picked: values.picked } : {})
  if (block?.type === 'order') return trimValues(values?.order !== undefined ? { order: values.order } : {})
  if (block?.type === 'sort') return trimValues(values?.sorted !== undefined ? { sorted: values.sorted } : {})
  return trimValues(values)
}

/** The app's own "Show the answer" rule for this kind of screen (src/lesson/reveal.ts). */
export function canReveal(block: Block | undefined, record: StepRecord | undefined): boolean {
  if (block?.type === 'step') return canShowAnswer(record)
  if (block?.type === 'choice') return canShowAnswerAfterTries(record, CHOICE_REVEAL_AFTER)
  if (block?.type === 'order') return canShowAnswerAfterTries(record, ORDER_REVEAL_AFTER)
  if (block?.type === 'sort') return canShowAnswerAfterTries(record, SORT_REVEAL_AFTER)
  return false
}

export function buildContext({ course, lesson, at, record, nodeName }: ContextInput): AskContext {
  const block = lesson.blocks[at]
  const position = course.lessons.findIndex((entry) => entry.id === lesson.id)
  const log = (record?.log ?? []).slice(-LOG_SENT).map((attempt) => {
    const sent: SentAttempt = { at: attempt.at, values: blockValues(block, attempt.values), result: attempt.result }
    if (attempt.slip) sent.slip = attempt.slip
    return sent
  })
  const context: AskContext = {
    courseId: course.id,
    courseTitle: course.title,
    nodeId: course.nodeId,
    lessonId: lesson.id,
    lessonTitle: lesson.title,
    lessonIndex: Math.max(0, position),
    lessonCount: course.lessons.length,
    screenIndex: at,
    screenCount: lesson.blocks.length,
    block,
    record: {
      attempts: record?.attempts ?? 0,
      hints: record?.hints ?? 0,
      solved: record?.solved ?? false,
      revealed: record?.revealed ?? false,
      log,
    },
    draft: blockValues(block, record?.draft),
    canReveal: canReveal(block, record),
  }
  if (nodeName) context.nodeName = nodeName
  return context
}

/** The facts about a step that can change while a chat is open. */
export interface StepSnapshot {
  draft: Record<string, string>
  attempts: number
  hints: number
  canReveal: boolean
  solved: boolean
  revealed: boolean
}

/**
 * `screen` is the block (any kind), or for older callers whether it is a step (true: a step,
 * false: a text screen).
 */
export function snapshot(record: StepRecord | undefined, screen: Block | boolean = true): StepSnapshot {
  const block = typeof screen === 'boolean' ? undefined : screen
  return {
    draft: block ? blockValues(block, record?.draft) : trimValues(record?.draft),
    attempts: record?.attempts ?? 0,
    hints: record?.hints ?? 0,
    canReveal: block ? canReveal(block, record) : screen === true && canShowAnswer(record),
    solved: record?.solved ?? false,
    revealed: record?.revealed ?? false,
  }
}

const sameDraft = (a: Record<string, string>, b: Record<string, string>) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => (a[key] ?? '') === (b[key] ?? ''))
}

/**
 * The update to send with a later message: the whole current snapshot when
 * anything differs from what the tutor was last told (or when that is not
 * known, after the chat was reopened), otherwise null.
 */
export function stepUpdate(last: StepSnapshot | undefined, now: StepSnapshot): StepSnapshot | null {
  if (
    last &&
    sameDraft(last.draft, now.draft) &&
    last.attempts === now.attempts &&
    last.hints === now.hints &&
    last.canReveal === now.canReveal &&
    last.solved === now.solved &&
    last.revealed === now.revealed
  ) {
    return null
  }
  return now
}

/** "About: One variable, The smallest best fit". */
export function aboutLine(lesson: Lesson, at: number): string {
  const block = lesson.blocks[at]
  const screen = block?.title ?? `screen ${at + 1} of ${lesson.blocks.length}`
  return `${screen}, ${lesson.title}`
}
