import { useMemo, useState } from 'react'
import { LinksContext } from '../lesson/links-context.ts'
import { Md } from '../lesson/Md.tsx'
import { readProgress } from '../lesson/progress-store.ts'
import type { Block, Course } from '../lesson/types.ts'
import { answerLines } from '../tools/so-far.ts'
import { Widget } from '../widgets/Widget.tsx'
import { openedLessons, searchLessons } from './lesson-search.ts'
import type { ScreenHit } from './lesson-search.ts'
import { useLessonTexts } from './lesson-texts.ts'
import 'katex/dist/katex.min.css'

interface Props {
  query: string
  courses: Course[]
  baseOf: (course: Course) => string
  onOpenLesson: (course: Course, lessonId: string) => void
}

/** What a question came to, now that it is answered. */
function Outcome({ block }: { block: Exclude<Block, { type: 'text' }> }) {
  return (
    <div className="again-answer">
      {block.type === 'step' && (
        <ul className="sofar-answer" aria-label="Answer">
          {answerLines(block.answer).map((line, i) => (
            <li key={i} className="sofar-line">
              {line.label && <Md className="sofar-label" text={line.label} inline />}
              <Md className="sofar-value" text={line.value} inline />
            </li>
          ))}
        </ul>
      )}
      {block.type === 'choice' &&
        block.options
          .filter((o) => o.correct)
          .map((o) => (
            <div key={o.id}>
              <Md text={`**${o.text}**`} />
              <Md text={o.say} />
            </div>
          ))}
      {block.type === 'order' && (
        <ol>
          {block.items.map((item) => (
            <li key={item.id}>
              <Md text={item.text} inline />
            </li>
          ))}
        </ol>
      )}
      {block.type === 'sort' &&
        block.groups.map((group) => (
          <div key={group.id}>
            <p className="sofar-name">{group.name}</p>
            <ul>
              {block.items
                .filter((item) => item.group === group.id)
                .map((item) => (
                  <li key={item.id}>
                    <Md text={`${item.text}: ${item.say}`} inline />
                  </li>
                ))}
            </ul>
          </div>
        ))}
      {block.solution && <Md text={block.solution} />}
    </div>
  )
}

/** A screen to read again: everything on it, with its answer, and nothing to fill in. */
function ScreenAgain({ hit, onOpenLesson }: { hit: ScreenHit } & Pick<Props, 'onOpenLesson'>) {
  const { block, course } = hit
  const links = useMemo(() => ({ nodeId: course.nodeId, courseId: course.id }), [course.nodeId, course.id])
  return (
    <LinksContext.Provider value={links}>
      <div className="again">
        {block.type === 'text' ? (
          <Md text={block.body} />
        ) : (
          <>
            {block.type === 'step' &&
              block.define?.map((d) => (
                <div key={d.term}>
                  <Md text={`**${d.term}**: ${d.meaning}`} />
                </div>
              ))}
            {block.why && <Md text={block.why} />}
            <Md text={block.prompt} />
          </>
        )}
        {block.widget && <Widget widget={block.widget} />}
        {block.type !== 'text' && <Outcome block={block} />}
        <button className="text-button" onClick={() => onOpenLesson(course, hit.lessonId)}>
          Open the lesson
        </button>
      </div>
    </LinksContext.Provider>
  )
}

/** The Courses menu's search over the screens he has been through. Loaded when he first searches: it carries KaTeX. */
export default function InLessons({ query, courses, baseOf, onOpenLesson }: Props) {
  const wanted = useMemo(() => openedLessons(courses, readProgress), [courses])
  const { texts, state } = useLessonTexts(wanted, baseOf)
  const [open, setOpen] = useState<string | null>(null)
  const hits = searchLessons(query, texts, readProgress)
  if (!wanted.length) return null

  return (
    <>
      <h2 className="menu-heading">In lessons you have done{state === 'loading' ? '' : ` (${hits.length === 20 ? '20+' : hits.length})`}</h2>
      {state === 'loading' && <p className="note">Looking…</p>}
      {state !== 'loading' && hits.length === 0 && <p className="note">Nothing in them matches.</p>}
      {state === 'failed' && <p className="note small">Some lessons could not be loaded, so they are not searched.</p>}
      <ul className="menu-list">
        {hits.map((hit) => {
          const key = `${hit.course.id}/${hit.lessonId}/${hit.block.id}`
          const shown = open === key
          return (
            <li key={key} className="lesson-hit">
              <button className="lesson-hit-main" aria-expanded={shown} onClick={() => setOpen(shown ? null : key)}>
                <span className="lesson-hit-title">{hit.title}</span>
                <span className="hit-where">
                  {hit.course.title} › {hit.lessonTitle}
                </span>
                {!shown && <span className="lesson-hit-snippet">{hit.snippet}</span>}
              </button>
              {shown && <ScreenAgain hit={hit} onOpenLesson={onOpenLesson} />}
            </li>
          )
        })}
      </ul>
    </>
  )
}
