// Making a new course by talking to the app (server kinds `new-course` and
// `build-course`, docs/ai-sessions.md section 10). The talk is an ordinary
// chat (turn, stop, transcript come from the Ask client); this adds the
// draft (the brief the session wrote, as the server parsed and checked it) and
// the build job. Everything from the server is checked here before the app
// shows it.

import { SESSION_ID, TutorError, createClient } from './client.ts'
import type { ChatClient } from './client.ts'

/** Draft and build ids are the server's secrets.token_hex(8). */
export const JOB_ID = /^[0-9a-f]{16}$/

export interface BriefLesson {
  title: string
  summary: string
}

export interface Brief {
  title: string | null
  courseId: string | null
  nodeId: string | null
  nodeName: string | null
  lessons: BriefLesson[]
  missingWidgets: string[]
  sources: { url: string; note: string }[]
  /** How long the build should take, as the planning session reckoned it; null from an older server. */
  minutes: number | null
}

export type DraftState = 'talking' | 'ready' | 'problems' | 'building' | 'built' | 'failed'

export interface Draft {
  id: string
  sessionId: string
  title: string
  state: DraftState
  brief: Brief | null
  problems: string[]
  build: { id: string; state: BuildState } | null
}

export type BuildState = 'queued' | 'running' | 'validating' | 'checking' | 'repairing' | 'done' | 'failed' | 'stopped'
export const BUILD_ACTIVE: BuildState[] = ['queued', 'running', 'validating', 'checking', 'repairing']

export interface Build {
  id: string
  draftId: string
  courseId: string
  title: string
  state: BuildState
  round: number
  log: { at: string; text: string }[]
  problems: string[]
  missingWidgets: string[]
  unread: boolean
  /** Minutes the build was expected to take, and has taken so far (or in all, once over). */
  estimate: number | null
  elapsed: number | null
  /** A change to a course that exists, not a new one; the rest is only for those. */
  update: boolean
  /** The session's own words on what is different now. */
  report: string
  canUndo: boolean
  undone: boolean
  canRetry: boolean
}

/** A course in the works: a note waiting its turn, or what became of it (GET /api/pending). */
export type PendingState = 'writing' | 'planning' | 'waiting' | 'ready' | 'failed' | 'done'

export interface PendingCourse {
  id: string
  state: PendingState
  title: string
  /** A change to a course that exists, not a new one. */
  update: boolean
  /** 1 for the next in line; null unless waiting. */
  place: number | null
  message: string | null
  draftId: string | null
  buildId: string | null
  buildState: BuildState | null
  courseId: string | null
  estimate: number | null
  elapsed: number | null
}

const DRAFT_STATES: DraftState[] = ['talking', 'ready', 'problems', 'building', 'built', 'failed']
const BUILD_STATES: BuildState[] = [...BUILD_ACTIVE, 'done', 'failed', 'stopped']

const PENDING_STATES: PendingState[] = ['writing', 'planning', 'waiting', 'ready', 'failed', 'done']

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
const jobId = (value: unknown) => (typeof value === 'string' && JOB_ID.test(value) ? value : null)
const str = (value: unknown, limit = 2000) => (typeof value === 'string' ? value.slice(0, limit) : '')
const strs = (value: unknown, limit = 2000) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string').map((v: string) => v.slice(0, limit)) : [])
const obj = (value: unknown): Record<string, unknown> | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null)
const orNull = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 200) : null)

export function parseBrief(value: unknown): Brief | null {
  const b = obj(value)
  if (!b) return null
  return {
    title: orNull(b.title),
    courseId: orNull(b.courseId),
    nodeId: orNull(b.nodeId),
    nodeName: orNull(b.nodeName),
    lessons: (Array.isArray(b.lessons) ? b.lessons : [])
      .map(obj)
      .filter((l): l is Record<string, unknown> => !!l)
      .map((l) => ({ title: str(l.title, 200), summary: str(l.summary, 400) }))
      .filter((l) => l.title),
    missingWidgets: strs(b.missingWidgets, 1000),
    sources: (Array.isArray(b.sources) ? b.sources : [])
      .map(obj)
      .filter((s): s is Record<string, unknown> => !!s)
      .map((s) => ({ url: str(s.url, 500), note: str(s.note, 300) }))
      .filter((s) => /^https?:\/\//.test(s.url)),
    minutes: num(b.minutes),
  }
}

/** A draft from the server, or null if it is not one. */
export function parseDraft(value: unknown): Draft | null {
  const d = obj(value)
  if (!d || typeof d.id !== 'string' || !JOB_ID.test(d.id) || typeof d.sessionId !== 'string' || !SESSION_ID.test(d.sessionId)) return null
  const state = DRAFT_STATES.includes(d.state as DraftState) ? (d.state as DraftState) : 'talking'
  const build = obj(d.build)
  return {
    id: d.id,
    sessionId: d.sessionId,
    title: str(d.title, 200) || 'New course',
    state,
    brief: parseBrief(d.brief),
    problems: strs(d.problems, 600),
    build:
      build && typeof build.id === 'string' && JOB_ID.test(build.id) && BUILD_STATES.includes(build.state as BuildState)
        ? { id: build.id, state: build.state as BuildState }
        : null,
  }
}

/** A build from the server, or null if it is not one. */
export function parseBuild(value: unknown): Build | null {
  const b = obj(value)
  if (!b || typeof b.id !== 'string' || !JOB_ID.test(b.id) || !BUILD_STATES.includes(b.state as BuildState)) return null
  return {
    id: b.id,
    draftId: typeof b.draftId === 'string' && JOB_ID.test(b.draftId) ? b.draftId : '',
    courseId: str(b.courseId, 60),
    title: str(b.title, 200) || 'New course',
    state: b.state as BuildState,
    round: typeof b.round === 'number' ? b.round : 0,
    log: (Array.isArray(b.log) ? b.log : [])
      .map(obj)
      .filter((l): l is Record<string, unknown> => !!l)
      .map((l) => ({ at: str(l.at, 40), text: str(l.text, 300) })),
    problems: strs(b.problems, 600),
    missingWidgets: strs(b.missingWidgets, 1000),
    unread: b.unread === true,
    estimate: num(b.estimate),
    elapsed: num(b.elapsed),
    update: b.update === true,
    report: str(b.report, 4000),
    canUndo: b.canUndo === true,
    undone: b.undone === true,
    canRetry: b.canRetry === true,
  }
}

/** A line of the list of courses in the works, or null if it is not one. */
export function parsePending(value: unknown): PendingCourse | null {
  const p = obj(value)
  if (!p || typeof p.id !== 'string' || !PENDING_STATES.includes(p.state as PendingState)) return null
  return {
    id: p.id.slice(0, 128),
    state: p.state as PendingState,
    title: str(p.title, 200) || 'New course',
    update: p.update === true,
    place: num(p.place),
    message: orNull(p.message),
    draftId: jobId(p.draftId),
    buildId: jobId(p.buildId),
    buildState: BUILD_STATES.includes(p.buildState as BuildState) ? (p.buildState as BuildState) : null,
    courseId: orNull(p.courseId),
    estimate: num(p.estimate),
    elapsed: num(p.elapsed),
  }
}

/** What the server said when it refused, in its own plain words where it gave them. */
async function refusal(response: Response, fallback: string): Promise<TutorError> {
  try {
    const body = obj(await response.json())
    if (body && typeof body.error === 'string') return new TutorError(body.error.slice(0, 300), response.status)
  } catch {
    // not JSON
  }
  return new TutorError(fallback, response.status)
}

export interface NewCourseClient extends ChatClient {
  /** Opens a new-course chat, from the node the map was on (a suggestion for the session). */
  createCourseChat(nodeId: string | null): Promise<{ sessionId: string; draftId: string }>
  draft(draftId: string): Promise<Draft | null>
  drafts(): Promise<Draft[]>
  startBuild(draftId: string): Promise<string>
  build(buildId: string): Promise<Build | null>
  builds(): Promise<Build[]>
  /** The courses in the works, the one being made first; null from a server without the list. */
  pending(): Promise<PendingCourse[] | null>
  stopBuild(buildId: string): Promise<void>
  /** Asks for a change to a course that exists. */
  askUpdate(courseId: string, text: string): Promise<void>
  /** Puts back the course as it was before this update. */
  undoUpdate(buildId: string): Promise<void>
  /** Queues again an update that failed or was stopped. */
  retryUpdate(buildId: string): Promise<void>
  /** Mark has opened the course: it is no longer "new, not yet read". */
  seen(buildId: string): Promise<void>
  /** Whether a course from a saved chat is built as soon as it is planned; null when the server cannot say. */
  autoBuild(): Promise<boolean | null>
  /** Switches that, and answers with what the server now has. */
  setAutoBuild(on: boolean): Promise<boolean | null>
}

const readAutoBuild = (settings: unknown) => {
  const value = obj(settings)?.autoBuild
  return typeof value === 'boolean' ? value : null
}

export function createCourseClient(base = './api/', fetcher: typeof fetch = (...args) => fetch(...args)): NewCourseClient {
  const chat = createClient(base, fetcher)
  const post = (path: string, body: unknown) =>
    fetcher(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const getJson = async (path: string) => {
    const response = await fetcher(`${base}${path}`, { cache: 'no-store' })
    if (response.status === 404) return null
    if (!response.ok) throw await refusal(response, `refused (${response.status})`)
    return (await response.json()) as unknown
  }

  return {
    ...chat,
    async createCourseChat(nodeId) {
      const response = await post('session', { kind: 'new-course', context: nodeId ? { nodeId } : {} })
      if (!response.ok) throw await refusal(response, `session refused (${response.status})`)
      const body = obj(await response.json())
      const sessionId = body?.sessionId
      const draftId = body?.draftId
      if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId) || typeof draftId !== 'string' || !JOB_ID.test(draftId)) {
        throw new TutorError('no session id')
      }
      return { sessionId, draftId }
    },
    async draft(draftId) {
      return parseDraft(await getJson(`draft?id=${encodeURIComponent(draftId)}`))
    },
    async drafts() {
      const body = obj(await getJson('drafts'))
      return (Array.isArray(body?.drafts) ? body.drafts : []).map(parseDraft).filter((d): d is Draft => !!d)
    },
    async startBuild(draftId) {
      const response = await post('build', { draftId })
      if (!response.ok) throw await refusal(response, `build refused (${response.status})`)
      const body = obj(await response.json())
      if (typeof body?.buildId !== 'string' || !JOB_ID.test(body.buildId)) throw new TutorError('no build id')
      return body.buildId
    },
    async build(buildId) {
      return parseBuild(await getJson(`build?id=${encodeURIComponent(buildId)}`))
    },
    async builds() {
      const body = obj(await getJson('builds'))
      return (Array.isArray(body?.builds) ? body.builds : []).map((b) => parseBuild({ log: [], ...obj(b) })).filter((b): b is Build => !!b)
    },
    async pending() {
      const body = obj(await getJson('pending'))
      return body && Array.isArray(body.courses) ? body.courses.map(parsePending).filter((p): p is PendingCourse => !!p) : null
    },
    async stopBuild(buildId) {
      try {
        await post('build/stop', { buildId })
      } catch {
        // The next poll says what happened.
      }
    },
    async askUpdate(courseId, text) {
      const response = await post('update', { courseId, text })
      if (!response.ok) throw await refusal(response, `update refused (${response.status})`)
    },
    async undoUpdate(buildId) {
      const response = await post('update/undo', { buildId })
      if (!response.ok) throw await refusal(response, `undo refused (${response.status})`)
    },
    async retryUpdate(buildId) {
      const response = await post('update/retry', { buildId })
      if (!response.ok) throw await refusal(response, `retry refused (${response.status})`)
    },
    async seen(buildId) {
      try {
        await post('build/seen', { buildId })
      } catch {
        // Only a mark; nothing depends on it.
      }
    },
    async autoBuild() {
      return readAutoBuild(obj(await getJson('state'))?.settings)
    },
    async setAutoBuild(on) {
      const response = await post('settings', { autoBuild: on })
      if (!response.ok) throw await refusal(response, `setting refused (${response.status})`)
      return readAutoBuild(await response.json())
    },
  }
}

/** Words for a build's state, as the progress view shows them. */
export function buildStateText(state: BuildState, update = false): string {
  if (update && state === 'running') return 'Changing the course'
  if (update && state === 'done') return 'Updated'
  return {
    queued: 'Starting',
    running: 'Writing the course',
    validating: 'Checking it with the validator',
    checking: 'Checking the facts against their sources',
    repairing: 'Fixing what the checks found',
    done: 'Ready',
    failed: 'Did not finish',
    stopped: 'Stopped',
  }[state]
}
