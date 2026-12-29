import { useId, useState } from 'react'
import { TutorError } from '../ai/client.ts'
import { MAX_REASON } from '../lesson/progress.ts'

interface Props {
  /** Sends the request to the PC; rejects with a plain sentence when it is refused. */
  onAsk: (text: string) => Promise<void>
  /** Opens the list of courses in the works, where the update shows. */
  onSeeWorks: () => void
}

/** "Ask for a change" under a course: a line that opens into a box. Shown only while the PC can be reached. */
export function AskChange({ onAsk, onSeeWorks }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'asked'>('idle')
  const [problem, setProblem] = useState<string | null>(null)

  if (state === 'asked') {
    return (
      <p className="note" role="status">
        Asked for. Your PC will change the course in the background.{' '}
        <button className="link" onClick={onSeeWorks}>
          See how it is going
        </button>
      </p>
    )
  }
  if (!open) {
    return (
      <button className="text-button review-line" onClick={() => setOpen(true)}>
        Ask for a change to this course
      </button>
    )
  }
  const send = async () => {
    setState('sending')
    setProblem(null)
    try {
      await onAsk(text.trim())
      setState('asked')
    } catch (error) {
      setProblem(error instanceof TutorError ? error.message : 'Your PC could not be reached. Try again.')
      setState('idle')
    }
  }
  return (
    <div className="ask-change">
      <label className="lesson-rating-label" htmlFor={id}>
        What should be different?
      </label>
      <textarea
        id={id}
        className="lesson-rating-reason"
        rows={3}
        maxLength={MAX_REASON}
        value={text}
        placeholder="More diagrams, a shorter lesson 2, …"
        onChange={(event) => setText(event.target.value)}
      />
      {problem && (
        <p className="note small" role="alert">
          {problem}
        </p>
      )}
      <button className="update-ask" disabled={!text.trim() || state === 'sending'} onClick={() => void send()}>
        {state === 'sending' ? 'Asking…' : 'Update the course'}
      </button>
      <button className="text-button" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </div>
  )
}
