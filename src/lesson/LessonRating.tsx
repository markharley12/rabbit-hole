import { useId } from 'react'
import { MAX_REASON } from './progress.ts'
import type { LessonFeedback } from './progress.ts'

interface Props {
  feedback: LessonFeedback | undefined
  onThumb: (thumb: 'up' | 'down') => void
  onReason: (reason: string) => void
  /** He has left the reason box: a good moment to send. */
  onReasonDone: () => void
  /** Asks the PC to change the course for the reason given. Absent when the PC's server cannot. */
  onAskChange?: () => void
}

function Thumb({ down }: { down?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <g transform={down ? 'rotate(180 12 12)' : undefined} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
        <path d="M7 11v9H4v-9h3Z" />
        <path d="M7 11l4-7c1.4 0 2.4 1.1 2 2.6L12.3 10h5.5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 16.5 20H7" />
      </g>
    </svg>
  )
}

/**
 * The end of a lesson: a thumb up or down, and a reason if he wants to give
 * one. Saved on the device at once with the lesson's progress; the planner of
 * later courses reads it (docs/ai-sessions.md section 12). Never a score.
 */
export function LessonRating({ feedback, onThumb, onReason, onReasonDone, onAskChange }: Props) {
  const reasonId = useId()
  const thumb = feedback?.thumb
  const reason = feedback?.reason?.trim() ?? ''
  const asked = reason !== '' && feedback?.change?.text === reason
  return (
    <section className="lesson-rating" aria-label="How was this lesson?">
      <p className="lesson-rating-question">How was this lesson?</p>
      <div className="lesson-rating-thumbs">
        <button
          type="button"
          className={thumb === 'up' ? 'thumb chosen' : 'thumb'}
          aria-pressed={thumb === 'up'}
          aria-label="Thumbs up"
          onClick={() => onThumb('up')}
        >
          <Thumb />
        </button>
        <button
          type="button"
          className={thumb === 'down' ? 'thumb chosen' : 'thumb'}
          aria-pressed={thumb === 'down'}
          aria-label="Thumbs down"
          onClick={() => onThumb('down')}
        >
          <Thumb down />
        </button>
      </div>
      {feedback && (
        <>
          <label className="lesson-rating-label" htmlFor={reasonId}>
            Why? (optional)
          </label>
          <textarea
            id={reasonId}
            className="lesson-rating-reason"
            rows={2}
            maxLength={MAX_REASON}
            value={feedback.reason ?? ''}
            placeholder={thumb === 'up' ? 'What worked' : 'What did not work'}
            onChange={(event) => onReason(event.target.value)}
            onBlur={onReasonDone}
          />
          <p className="lesson-rating-saved" role="status">
            {!asked
              ? 'Saved. It helps shape your next courses.'
              : feedback.sent === feedback.at
                ? 'Asked for. Your PC will change the course in the background; it shows under In the works, in Courses.'
                : 'Asked for. It goes to your PC the next time it can be reached.'}
          </p>
          {onAskChange && !asked && (
            <button type="button" className="update-ask" disabled={!reason} onClick={onAskChange}>
              {thumb === 'down' ? 'Update this course to fix it' : 'Update this course with this'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
