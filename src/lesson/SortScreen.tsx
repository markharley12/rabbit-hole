import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Md } from './Md.tsx'
import type { Attempt, StepRecord } from './progress.ts'
import { canShowAnswerAfterTries } from './reveal.ts'
import { newSeed } from './seed.ts'
import { SORT_REVEAL_AFTER, allPlaced, besideWidth, gradeSort, parseSorted, rightPlaces, shownItems, sortValues } from './sort.ts'
import type { Placement, SortVerdict } from './sort.ts'
import type { SortBlock } from './types.ts'
import { Widget } from '../widgets/Widget.tsx'

interface Props {
  block: SortBlock
  record: StepRecord | undefined
  onDraft: (values: Record<string, string>) => void
  onAttempt: (attempt: Attempt) => void
  onHint: () => void
  onReveal: () => void
  onNext: () => void
}

/**
 * Several cases, each to be put in one of a few groups by tapping the group's name under it. A
 * wrong Check says how many are right and marks the first wrong one only; the answer is offered
 * after two wrong tries, and never shown unasked.
 */
export function SortScreen({ block, record, onDraft, onAttempt, onHint, onReveal, onNext }: Props) {
  const [seed] = useState(() => record?.draft?.seed || newSeed())
  const [chosen, setChosen] = useState<Placement>(() => parseSorted(block, record?.draft))
  const [verdict, setVerdict] = useState<SortVerdict | null>(null)
  const feedback = useRef<HTMLDivElement>(null)

  const solved = record?.solved ?? false
  const revealed = record?.revealed ?? false
  const finished = solved || revealed
  const hints = record?.hints ?? 0
  const items = shownItems(block, seed)
  const placed = finished ? rightPlaces(block) : chosen

  // Save the seed at once, so even an untouched screen opens in the same order next time.
  const saved = useRef(!!record?.draft?.seed)
  useEffect(() => {
    if (saved.current) return
    saved.current = true
    onDraft(sortValues(block, chosen, seed))
  }, [block, chosen, seed, onDraft])

  useEffect(() => {
    if (verdict) feedback.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [verdict])

  const put = (item: string, group: string) => {
    if (finished) return
    const next = { ...chosen, [item]: group }
    setChosen(next)
    setVerdict(null)
    onDraft(sortValues(block, next, seed))
  }

  const submit = () => {
    if (finished || !allPlaced(block, chosen)) return
    const result = gradeSort(items, chosen)
    setVerdict(result)
    onAttempt({ at: new Date().toISOString(), values: sortValues(block, chosen, seed), result: result.status === 'correct' ? 'correct' : 'wrong' })
  }

  const canReveal = canShowAnswerAfterTries(record, SORT_REVEAL_AFTER)
  const marked = verdict?.status === 'wrong' ? verdict.firstOut.id : undefined

  const beside = besideWidth(block)

  return (
    <>
      <div className="lesson-body">
        {block.title && <h2 className="screen-title">{block.title}</h2>}
        {block.why && <Md className="why" text={block.why} />}
        <Md className="prompt" text={block.prompt} />
        {block.widget && <Widget widget={block.widget} />}

        <ul className={beside ? 'sort-list beside' : 'sort-list'} style={beside ? { '--group': `${beside}px` } as CSSProperties : undefined} aria-label="Things to sort">
          {items.map((item) => {
            const name = `sort-${block.id}-${item.id}`
            return (
              <li key={item.id} className={['sort-row', item.id === marked && 'off', finished && 'right'].filter(Boolean).join(' ')}>
                <div id={name}>
                  <Md text={item.text} />
                  {item.id === marked && <span className="quiz-sr">Not in the right group yet.</span>}
                </div>
                <div className="sort-groups" role="group" aria-labelledby={name}>
                  {block.groups.map((group) => (
                    <button key={group.id} type="button" className="sort-group" aria-pressed={placed[item.id] === group.id} disabled={finished} onClick={() => put(item.id, group.id)}>
                      {group.name}
                    </button>
                  ))}
                </div>
                {finished && <Md className="sort-say" text={item.say} />}
              </li>
            )
          })}
        </ul>

        <div className="feedback-live" role="status" ref={feedback}>
          {verdict?.status === 'wrong' && (
            <div className="feedback wrong">
              <p className="feedback-head">
                Not yet: {verdict.right} of {items.length} are in the right group.
              </p>
              <p>Look again at the one marked{items.length - verdict.right > 1 ? ', then at the rest' : ''}.</p>
            </div>
          )}
          {solved && (
            <div className="feedback right">
              <p className="feedback-head">Right, all of them.</p>
            </div>
          )}
          {revealed && !solved && (
            <div className="feedback shown">
              <p className="feedback-head">That's the answer. Worth coming back to.</p>
            </div>
          )}
        </div>
        {finished && block.solution && <Md className="solution" text={block.solution} />}

        {hints > 0 && !finished && block.hint && (
          <ol className="hints" aria-label="Hint">
            <li>
              <Md text={block.hint} />
            </li>
          </ol>
        )}
      </div>

      <footer className="lesson-action">
        {!finished && (block.hint || canReveal) && (
          <div className="secondary">
            {block.hint && hints === 0 && (
              <button className="text-button" onClick={onHint}>
                Hint
              </button>
            )}
            {canReveal && (
              <button className="text-button" onClick={onReveal}>
                Show the answer
              </button>
            )}
          </div>
        )}
        {finished ? (
          <button className="primary" onClick={onNext}>
            {block.next}
          </button>
        ) : (
          <button className="primary" onClick={submit} disabled={!allPlaced(block, chosen)}>
            Check
          </button>
        )}
      </footer>
    </>
  )
}
