// A copy of this device's progress on the PC (docs/ai-sessions.md section 14), and bringing back
// what another device copied there. The device stays the one that keeps it: the copy is there for
// a lost phone, a cleared browser, or carrying on at the computer. Sent only to a server that says
// it takes it, so the public website, which has none, never gets a request with progress in it.

import { parseRecord } from '../lesson/progress.ts'
import { readProgress, writeProgress } from '../lesson/progress-store.ts'
import { parseReview } from '../review/review-record.ts'
import { writeReview } from '../review/review-store.ts'
import { loadNotes, parseNotes, saveNotes } from '../tools/cheat-notes.ts'
import { addsToCourse, mergeCourse, mergeNotes, mergeReview } from './merge.ts'

const PREFIX = 'rabbit-hole:'
const STATE_KEY = 'rabbit-hole:backup'
/** What is copied, by its name in storage without the prefix. Scratch pads are left out: large, and soon stale. */
const NAME = /^(review|(progress|cheatsheet-notes):[a-z0-9]+(-[a-z0-9]+)*)$/
/** Characters of records in one request; the server takes 2 MB. */
const BATCH = 500_000
const TIMEOUT = 8000
/** Everything goes again after this long, in case the PC's own copy was lost. */
const WHOLE_AGAIN = 7 * 86_400_000

interface BackupState {
  format: 1
  /** Made on this device; names its copy on the PC. */
  device: string
  /** A hash of each record as the PC last confirmed it. */
  sent: Record<string, string>
  /** When the PC last confirmed a copy, and when everything was last sent. */
  at?: string
  whole?: string
}

function newDevice(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function readState(): BackupState {
  try {
    const value = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as BackupState | null
    if (value?.format === 1 && /^[a-f0-9]{32}$/.test(value.device) && typeof value.sent === 'object' && value.sent) return value
  } catch {
    // Unreadable: start again with a new copy.
  }
  return { format: 1, device: newDevice(), sent: {} }
}

const saveState = (state: BackupState) => {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state))
  } catch {
    // Then it is sent again next time, which changes nothing.
  }
}

/** A short hash (FNV-1a) with the length: only to see that a record has changed. */
function mark(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return `${text.length}-${(h >>> 0).toString(36)}`
}

/** Every record on the device that is copied, as stored. */
function stored(): [name: string, text: string][] {
  const out: [string, string][] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      const name = key?.startsWith(PREFIX) ? key.slice(PREFIX.length) : ''
      const text = NAME.test(name) ? localStorage.getItem(key!) : null
      if (text) out.push([name, text])
    }
  } catch {
    // Storage blocked: nothing was kept, so there is nothing to copy.
  }
  return out
}

/** What this device is called in the list on another one. */
export function deviceLabel(agent = navigator.userAgent): string {
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/iPad/.test(agent)) return 'iPad'
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? 'Android phone' : 'Android tablet'
  if (/Windows/.test(agent)) return 'Windows computer'
  if (/Mac OS X/.test(agent)) return 'Mac'
  if (/Linux/.test(agent)) return 'Linux computer'
  return 'Another device'
}

async function ask(url: string, fetcher: typeof fetch, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT)
  try {
    const response = await fetcher(url, { ...init, cache: 'no-store', signal: controller.signal })
    return response.ok ? await response.json() : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function takesProgress(base: string, fetcher: typeof fetch): Promise<boolean> {
  const state = (await ask(`${base}state`, fetcher)) as { ok?: unknown; accepts?: unknown } | null
  return state?.ok === true && Array.isArray(state.accepts) && state.accepts.includes('progress')
}

let running: Promise<void> | null = null

/** Copies what has changed since the PC last confirmed it. Never throws; with the PC off it waits for the next time. */
export function copyProgress(base = './api/', fetcher: typeof fetch = (...args) => fetch(...args)): Promise<void> {
  // A browser driven by a program is somebody testing the app, not him learning.
  if (navigator.webdriver) return Promise.resolve()
  running ??= copyOnce(base, fetcher).finally(() => (running = null))
  return running
}

async function copyOnce(base: string, fetcher: typeof fetch): Promise<void> {
  const state = readState()
  const now = new Date()
  const whole = !state.whole || now.getTime() - new Date(state.whole).getTime() > WHOLE_AGAIN
  const waiting = stored().filter(([name, text]) => whole || state.sent[name] !== mark(text))
  if (!waiting.length || !(await takesProgress(base, fetcher))) return

  while (waiting.length) {
    const batch = [waiting.shift()!]
    let size = batch[0][1].length
    while (waiting.length && size + waiting[0][1].length <= BATCH) {
      size += waiting[0][1].length
      batch.push(waiting.shift()!)
    }
    const entries: Record<string, unknown> = {}
    for (const [name, text] of batch) {
      try {
        entries[name] = JSON.parse(text)
      } catch {
        // A record that cannot be read here would be no use there.
      }
    }
    if (!Object.keys(entries).length) continue
    const answer = (await ask(`${base}progress`, fetcher, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ device: state.device, label: deviceLabel(), entries }),
    })) as { saved?: unknown; refused?: unknown } | null
    if (!Array.isArray(answer?.saved)) return
    const settled = new Set([...answer.saved, ...(Array.isArray(answer.refused) ? answer.refused : [])])
    for (const [name, text] of batch) if (settled.has(name)) state.sent[name] = mark(text)
    state.at = now.toISOString()
    saveState(state)
  }
  if (whole) saveState({ ...state, whole: now.toISOString() })
}

/** Another device's copy on the PC, when it has something this one does not. */
export interface OtherDevice {
  device: string
  label: string
  saved: string
  /** Courses it got further in than this device. */
  courses: number
  entries: Record<string, unknown>
}

export interface Backups {
  /** When this device was last copied; undefined when it never was. */
  at?: string
  others: OtherDevice[]
}

const PROGRESS = 'progress:'
const NOTES = 'cheatsheet-notes:'
const text = (value: unknown) => JSON.stringify(value)

/** The copies on the PC worth bringing here, the newest first; null when the PC cannot be reached. */
export async function readBackups(base = './api/', fetcher: typeof fetch = (...args) => fetch(...args)): Promise<Backups | null> {
  if (!(await takesProgress(base, fetcher))) return null
  const answer = (await ask(`${base}progress`, fetcher)) as { devices?: unknown } | null
  if (!Array.isArray(answer?.devices)) return null
  const { device: own, at } = readState()
  const others: OtherDevice[] = []
  for (const value of answer.devices as Partial<OtherDevice>[]) {
    if (!value || typeof value.device !== 'string' || value.device === own || typeof value.entries !== 'object' || !value.entries) continue
    const courses = Object.entries(value.entries).filter(
      ([name, record]) => NAME.test(name) && name.startsWith(PROGRESS) && addsToCourse(readProgress(name.slice(PROGRESS.length)), parseRecord(text(record))),
    ).length
    if (!courses) continue
    others.push({
      device: value.device,
      label: typeof value.label === 'string' ? value.label.slice(0, 40) : 'Another device',
      saved: typeof value.saved === 'string' ? value.saved : '',
      courses,
      entries: value.entries,
    })
  }
  return { at, others }
}

/** Adds what the other device has to what is here. */
export function bringHere({ entries }: Pick<OtherDevice, 'entries'>) {
  for (const [name, record] of Object.entries(entries)) {
    if (!NAME.test(name)) continue
    if (name === 'review') writeReview((here) => mergeReview(here, parseReview(text(record))))
    else if (name.startsWith(PROGRESS)) writeProgress(name.slice(PROGRESS.length), (here) => mergeCourse(here, parseRecord(text(record))))
    else {
      const course = name.slice(NOTES.length)
      const here = loadNotes(course)
      const merged = mergeNotes(here, parseNotes(text(record)))
      if (merged !== here) saveNotes(course, merged)
    }
  }
  // What is due comes from the progress too, and only a write here makes the app count it again.
  writeReview((here) => ({ ...here }))
}
