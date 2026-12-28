import type { FactFile } from '../lesson/types.ts'
import { formatChecked } from '../resources.ts'
import { useFetched } from './fetched.ts'
import { formatAsOf, lessonSources, oldestChecked } from './sources.ts'

interface Props {
  lessonId: string
  /** Where the course's files are served, ending in a slash. */
  base: string
}

/** The pages a lesson rests on, each with the facts taken from it. In the dock, and at the lesson's end. */
export function Sources({ lessonId, base }: Props) {
  const loaded = useFetched<FactFile>(`${base}facts.json`)
  if (loaded.state === 'loading') return <p className="status-inline">Loading the sources…</p>
  if (loaded.state === 'failed') {
    return (
      <p className="status-inline" role="alert">
        The sources could not be loaded ({loaded.reason}).
      </p>
    )
  }
  const groups = lessonSources(loaded.value, lessonId)
  const checked = oldestChecked(groups)
  return (
    <div className="sources">
      <ul className="reading-list">
        {groups.map(({ source, facts }) => (
          <li key={source.id} className="reading-row">
            <p className="reading-title">
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                {source.title}
              </a>
            </p>
            <p className="reading-meta">{source.by}</p>
            <ul className="source-facts">
              {facts.map((fact) => (
                <li key={fact.id}>
                  {fact.claim} {fact.asOf && <span className="source-as-of">as of {formatAsOf(fact.asOf)}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {checked && <p className="note small">Each page was read on or after {formatChecked(checked)}.</p>}
    </div>
  )
}
