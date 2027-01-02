import { useEffect, useState } from 'react'
import { ago } from '../where-i-am.ts'
import { bringHere, copyProgress, readBackups } from './backup.ts'
import type { Backups, OtherDevice } from './backup.ts'

const courses = (n: number) => (n === 1 ? '1 course' : `${n} courses`)

/** On "Where I am": when this device was last copied to the PC, and what another one has that this one does not. */
export function BackupLines({ now }: { now: Date }) {
  const [backups, setBackups] = useState<Backups | null>(null)
  const [brought, setBrought] = useState<OtherDevice | null>(null)

  useEffect(() => {
    let live = true
    void copyProgress()
      .then(() => readBackups())
      .then((found) => live && setBackups(found))
    return () => {
      live = false
    }
  }, [brought])

  if (!backups || (!backups.at && !backups.others.length && !brought)) return null
  const bring = (other: OtherDevice) => {
    bringHere(other)
    setBrought(other)
  }
  return (
    <>
      <h2 className="menu-heading">Copy on your PC</h2>
      {backups.at && <p className="note">This device's progress was last copied to your PC {ago(backups.at, now) ?? 'today'}.</p>}
      {brought && (
        <p className="note" role="status">
          Brought over from the {brought.label}.
        </p>
      )}
      {backups.others
        .filter((other) => other.device !== brought?.device)
        .slice(0, 4)
        .map((other) => (
          <div key={other.device} className="backup-other">
            <p className="note">
              {other.label}
              {ago(other.saved, now) ? `, copied ${ago(other.saved, now)}` : ''}: further on in {courses(other.courses)}.
            </p>
            <button className="text-button review-line" onClick={() => bring(other)}>
              Add its progress to this device
            </button>
          </div>
        ))}
    </>
  )
}
