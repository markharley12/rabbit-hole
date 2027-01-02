import { useEffect, useMemo, useRef, useState } from 'react'
import { LinksContext } from './links-context.ts'
import { Md } from './Md.tsx'
import type { Attempt } from './progress.ts'
import { askForChange, finishLesson, goTo, openLesson, recordAttempt, resumeAt, revealAnswer, saveDraft, setReason, setThumb, takeHint } from './progress.ts'
import { newFeedbackId, sendPendingFeedback } from './feedback-sync.ts'
import { LessonRating } from './LessonRating.tsx'
import { courseFinished } from '../courses.ts'
import { readProgress, useProgress } from './progress-store.ts'
import { ChatStore, chatKey, useTutorAvailable } from '../ai/chat-store.ts'
import { createClient } from '../ai/client.ts'
import { useServerLacks } from '../ai/server-offers.ts'
import type { ChatClient } from '../ai/client.ts'
import { aboutLine, buildContext, snapshot } from '../ai/context.ts'
import type { AskOption } from '../tools/lesson-tools.tsx'
import { ChoiceScreen } from './ChoiceScreen.tsx'
import { OrderScreen } from './OrderScreen.tsx'
import { SortScreen } from './SortScreen.tsx'
import { StepScreen } from './StepScreen.tsx'
import type { Course, Lesson, TextBlock } from './types.ts'
import { readingNodes } from '../resources.ts'
import type { ReadingSource } from '../resources.ts'
import { useLessonTools } from '../tools/lesson-tools.tsx'
import { Sources } from '../tools/Sources.tsx'
import { ToolDock } from '../tools/ToolDock.tsx'
import { Widget } from '../widgets/Widget.tsx'
import 'katex/dist/katex.min.css'

interface Props {
  course: Course
  lessonId: string
  /** Where the course's files are served, ending in a slash. */
  base: string
  onClose: () => void
  onOpenLesson: (lessonId: string) => void
  /** Where to find reading for the course's node and its ancestors; omitted when the app has none. */
  reading?: ReadingSource
  /**
   * The courses that `need` this one (its tunnels, reversed). After the last lesson the first not
   * finished becomes the one recommendation. Omitted or empty: the end of the course is as before.
   */
  leadsTo?: Course[]
  onOpenCourse?: (course: Course) => void
  /** Given only when the server on the PC can make a course: "Go deeper from here", at the end of a lesson. */
  onGoDeeper?: () => void
  /** The tutor's server (tests pass a fake); by default the one this app is served from. */
  tutor?: ChatClient
  /** Sends the lesson feedback waiting on the device to the PC (tests pass a fake). */
  sendFeedback?: () => void
}

const defaultSendFeedback = () => {
  void sendPendingFeedback()
}

const defaultTutor = createClient()

type Loaded = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; lesson: Lesson }

const now = () => new Date().toISOString()

function TextScreen({ block, onNext }: { block: TextBlock; onNext: () => void }) {
  return (
    <>
      <div className="lesson-body">
        {block.title && <h2 className="screen-title">{block.title}</h2>}
        <Md className="prompt" text={block.body} />
        {block.widget && <Widget widget={block.widget} />}
      </div>
      <footer className="lesson-action">
        <button className="primary" onClick={onNext}>
          {block.next}
        </button>
      </footer>
    </>
  )
}

/** A lesson, full screen over the map: one screen at a time, resuming where it was left. */
export default function LessonView({ course, lessonId, base, onClose, onOpenLesson, reading, leadsTo = [], onOpenCourse, onGoDeeper, tutor = defaultTutor, sendFeedback = defaultSendFeedback }: Props) {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [record, update] = useProgress(course.id)
  const body = useRef<HTMLDivElement>(null)
  const entry = course.lessons.find((l) => l.id === lessonId)
  const position = course.lessons.findIndex((l) => l.id === lessonId)
  const following = course.lessons[position + 1]

  useEffect(() => {
    let live = true
    setLoaded({ state: 'loading' })
    fetch(`${base}${lessonId}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
        return response.json() as Promise<Lesson>
      })
      .then((lesson) => live && setLoaded({ state: 'ready', lesson }))
      .catch((error: unknown) => live && setLoaded({ state: 'failed', reason: error instanceof Error ? error.message : String(error) }))
    return () => {
      live = false
    }
  }, [base, lessonId])

  useEffect(() => {
    if (loaded.state === 'ready') update((r) => openLesson(r, lessonId, now()))
  }, [loaded.state, lessonId, update])

  const lesson = loaded.state === 'ready' ? loaded.lesson : null
  const total = lesson?.blocks.length ?? 0
  const lessonRecord = record.lessons[lessonId]
  const at = resumeAt(lessonRecord, lesson?.blocks ?? [])

  // Each new screen starts at its top.
  useEffect(() => {
    const element = body.current?.querySelector('.lesson-body')
    if (element) element.scrollTop = 0
  }, [at, lessonId])

  const links = useMemo(() => ({ nodeId: course.nodeId, courseId: course.id }), [course.nodeId, course.id])
  const readingHere = useMemo(() => (reading ? readingNodes(reading.layout, course.nodeId, reading.counts) : []), [reading, course.nodeId])

  // The Ask tutor: shown only when its server answered (a course works with no AI).
  const [chats] = useState(() => new ChatStore(tutor))
  useEffect(() => () => chats.dispose(), [chats])
  const { available, recheck } = useTutorAvailable(tutor)
  // With the PC off the request waits on the phone, so only a server that answers and cannot do it hides the button.
  const noUpdates = useServerLacks('update-course', lessonId)
  const nodeName = reading?.layout.byId.get(course.nodeId)?.node.name
  const shownBlock = lesson?.blocks[at]
  const ask = useMemo<AskOption | undefined>(() => {
    if (!available || !lesson || !shownBlock) return undefined
    // Read at the moment a message is sent, so the tutor sees the latest draft and attempts.
    const stepRecord = () => readProgress(course.id).lessons[lesson.id]?.steps[shownBlock.id]
    return {
      store: chats,
      about: aboutLine(lesson, at),
      isStep: shownBlock.type !== 'text',
      target: {
        key: chatKey(course.id, lesson.id, shownBlock.id),
        context: () => buildContext({ course, lesson, at, record: stepRecord(), nodeName }),
        snapshot: () => snapshot(stepRecord(), shownBlock),
      },
    }
  }, [available, lesson, shownBlock, at, course, nodeName, chats])
  const tools = useLessonTools({ course, lessonId, lesson: lesson ?? undefined, at, base, reading: reading && { nodes: readingHere, base: reading.base }, ask, onOpen: recheck })

  const header = (subtitle: string) => (
    <header className="lesson-bar">
      <button className="icon-button" onClick={onClose} aria-label="Close the lesson">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <div className="lesson-heading">
        <p className="lesson-title">{entry?.title ?? lessonId}</p>
        <p className="lesson-sub">{subtitle}</p>
      </div>
      {lesson && at > 0 ? (
        <button className="icon-button" onClick={() => update((r) => goTo(r, lessonId, at - 1, now(), lesson.blocks[at - 1].id))} aria-label="Previous screen">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      ) : (
        <span className="icon-spacer" />
      )}
    </header>
  )

  if (!lesson) {
    return (
      <div className="lesson" role="dialog" aria-label={entry?.title ?? 'Lesson'}>
        {header(loaded.state === 'loading' ? 'Loading…' : 'Not available')}
        <div className="lesson-body">
          <p className="status-inline" role={loaded.state === 'failed' ? 'alert' : undefined}>
            {loaded.state === 'failed' ? `This lesson could not be loaded (${loaded.reason}).` : 'Loading the lesson…'}
          </p>
        </div>
      </div>
    )
  }

  const block = lesson.blocks[at]
  const advance = () => update((r) => (at + 1 >= total ? finishLesson(r, lessonId, total, now()) : goTo(r, lessonId, at + 1, now(), lesson.blocks[at + 1].id)))

  // Read now, not from App: finishing a course changes progress that App does not watch.
  const nextCourse = !following ? leadsTo.find((c) => !courseFinished(c, readProgress(c.id))) : undefined

  let screen
  if (!block) {
    const steps = lesson.blocks.filter((b) => b.type !== 'text')
    screen = (
      <>
        <div className="lesson-body">
          <h2 className="screen-title">Lesson done</h2>
          <ul className="done-list">
            {steps.map((step) => {
              const r = lessonRecord?.steps[step.id]
              const mark = r?.solved ? '✓' : r?.revealed ? 'shown' : '–'
              return (
                <li key={step.id}>
                  <span className="done-mark">{mark}</span> {step.title ?? step.id}
                </li>
              )
            })}
          </ul>
          {lesson.sideQuest && (
            <details className="side-quest">
              <summary>Optional: {lesson.sideQuest.title}</summary>
              <Md text={lesson.sideQuest.body} />
            </details>
          )}
          {course.facts && (
            <details className="side-quest">
              <summary>Sources for this lesson</summary>
              <Sources lessonId={lessonId} base={base} />
            </details>
          )}
          {onGoDeeper && (
            <button className="text-button go-deeper" onClick={onGoDeeper}>
              Go deeper from here
            </button>
          )}
          <LessonRating
            feedback={lessonRecord?.feedback}
            onThumb={(thumb) => {
              update((r) => setThumb(r, lessonId, thumb, newFeedbackId(), now()))
              sendFeedback()
            }}
            onReason={(reason) => update((r) => setReason(r, lessonId, reason, now()))}
            onReasonDone={sendFeedback}
            onAskChange={
              noUpdates
                ? undefined
                : () => {
                    update((r) => askForChange(r, lessonId, now()))
                    sendFeedback()
                  }
            }
          />
        </div>
        <footer className="lesson-action">
          {following ? (
            <button className="primary" onClick={() => onOpenLesson(following.id)}>
              Next lesson: {following.title}
            </button>
          ) : nextCourse && onOpenCourse ? (
            // One recommendation, never a list; the way back is a quiet second choice.
            <>
              <button className="primary" onClick={() => onOpenCourse(nextCourse)}>
                Next course: {nextCourse.title}
              </button>
              <button className="text-button" onClick={onClose}>
                Back to the map
              </button>
            </>
          ) : (
            <button className="primary" onClick={onClose}>
              Course finished: back to the map
            </button>
          )}
        </footer>
      </>
    )
  } else if (block.type === 'text') {
    screen = <TextScreen key={block.id} block={block} onNext={advance} />
  } else {
    // A step, a quiz question and an ordering puzzle share one record and one set of callbacks.
    const shared = {
      record: lessonRecord?.steps[block.id],
      onDraft: (values: Record<string, string>) => update((r) => saveDraft(r, lessonId, block.id, values, now())),
      onAttempt: (attempt: Attempt) => update((r) => recordAttempt(r, lessonId, block.id, attempt)),
      onHint: () => update((r) => takeHint(r, lessonId, block.id, now())),
      onReveal: () => update((r) => revealAnswer(r, lessonId, block.id, now())),
      onNext: advance,
    }
    screen =
      block.type === 'choice' ? (
        <ChoiceScreen key={block.id} block={block} {...shared} />
      ) : block.type === 'order' ? (
        <OrderScreen key={block.id} block={block} {...shared} />
      ) : block.type === 'sort' ? (
        <SortScreen key={block.id} block={block} {...shared} />
      ) : (
        <StepScreen key={block.id} block={block} {...shared} />
      )
  }

  return (
    <LinksContext.Provider value={links}>
      <div
        className={block ? 'lesson has-tools' : 'lesson'}
        role="dialog"
        aria-label={lesson.title}
        ref={body}
      >
        {header(block ? `${at + 1} of ${total}` : 'Done')}
        <div className="lesson-progress" aria-hidden="true">
          {lesson.blocks.map((b, i) => (
            <span key={b.id} className={i < at || (!block && i < total) ? 'seg done' : i === at ? 'seg here' : 'seg'} />
          ))}
        </div>
        {screen}
        {block && <ToolDock tools={tools} />}
      </div>
    </LinksContext.Provider>
  )
}
