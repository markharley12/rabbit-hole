import type { Subject } from '../subjects.ts'

interface Props {
  subjects: Subject[]
  /** The id of the map being shown. */
  current: string
  onSwitch: (id: string) => void
}

/** Which map is shown: one button per subject, under the top bar. */
export function MapSwitch({ subjects, current, onSwitch }: Props) {
  return (
    <div className="map-switch" role="group" aria-label="Which map">
      {subjects.map((subject) => (
        <button key={subject.id} aria-pressed={subject.id === current} onClick={() => onSwitch(subject.id)}>
          {subject.label}
        </button>
      ))}
    </div>
  )
}
