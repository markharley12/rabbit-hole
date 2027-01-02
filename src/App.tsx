import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { MapView } from './map/MapView.tsx'
import { ancestry } from './map/layout.ts'
import type { Rect } from './map/layout.ts'
import { NodeSheet } from './components/NodeSheet.tsx'
import { unfinished } from './ai/pending.ts'
import { usePending } from './ai/use-pending.ts'
import { TopBar } from './components/TopBar.tsx'
import { applyTheme, initialTheme, saveTheme } from './theme.ts'
import type { Theme } from './theme.ts'
import type { Course } from './lesson/types.ts'
import { SUBJECTS, courseBase, joinParts, loadCourses, loadMap, partOf, readingBase } from './subjects.ts'
import type { Part } from './subjects.ts'
import { lessonHash, parseRoute, resolveLesson } from './route.ts'
import { countCourses, groupByNode, tunnelsOf } from './courses.ts'
import { nextUp } from './lesson/progress.ts'
import { readProgress } from './lesson/progress-store.ts'
import { sendPendingFeedback } from './lesson/feedback-sync.ts'
import { copyProgress } from './backup/backup.ts'
import { CoursesMenu } from './components/CoursesMenu.tsx'
import { WhereIAm } from './components/WhereIAm.tsx'
import { UpdateBar } from './components/UpdateBar.tsx'
import { parseIndex } from './resources.ts'
import type { ReadingSource } from './resources.ts'
import { useReviewQueue } from './review/use-review-queue.ts'
import { useServerOffers } from './ai/server-offers.ts'
import { createCourseClient } from './ai/course-client.ts'
import { refreshCourse } from './course-files.ts'

// The lesson screens, KaTeX and the widgets load only when a lesson opens.
const LessonView = lazy(() => import('./lesson/LessonView.tsx'))
// Review shows lessons' steps, so it needs KaTeX too.
const ReviewView = lazy(() => import('./review/ReviewView.tsx'))
// Making a course by talking to the server on the PC: the chat and KaTeX.
const NewCourse = lazy(() => import('./ai/NewCourse.tsx'))

const courseMaker = createCourseClient()

// Heights the map must keep clear of, in CSS pixels. They match styles.css
// (--bar and --peek); the map only uses them to centre things, so a few
// pixels of safe-area inset either way does not matter.
const BAR = 56
const PEEK = 150

const subscribeHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}
const readHash = () => decodeURIComponent(window.location.hash.slice(1))

const subscribeResize = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}
// One string, so the snapshot is stable between resizes.
const readSize = () => `${window.innerWidth}x${window.innerHeight}`

type Loaded = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; parts: Part[] }

export default function App() {
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' })
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [refit, setRefit] = useState(0)
  const [courseList, setCourseList] = useState<Course[]>([])
  const [readingCounts, setReadingCounts] = useState<Record<string, Record<string, number>>>({})
  // Whether the open lesson was opened from the map in this page, so closing
  // it can step back through history instead of piling up entries.
  const openedHere = useRef(false)
  // The focused node is the URL's hash, so the phone's back button steps back
  // out of the rabbit hole and a link opens at a node.
  const hash = useSyncExternalStore(subscribeHash, readHash)
  const size = useSyncExternalStore(subscribeResize, readSize)

  useEffect(() => applyTheme(theme), [theme])

  useEffect(() => {
    let live = true
    // One file missing only leaves its part of the map out.
    Promise.allSettled(SUBJECTS.map(loadMap)).then((results) => {
      if (!live) return
      const parts = results.flatMap((result, i): Part[] => {
        if (result.status === 'fulfilled') return [{ subject: SUBJECTS[i], document: result.value }]
        console.warn(`No ${SUBJECTS[i].id} map.`, result.reason)
        return []
      })
      const [first] = results
      if (parts.length) setLoaded({ state: 'ready', parts })
      else if (first.status === 'rejected') setLoaded({ state: 'failed', reason: first.reason instanceof Error ? first.reason.message : String(first.reason) })
    })
    return () => {
      live = false
    }
  }, [])

  // Courses are an extra: if the index is missing, the map still works.
  useEffect(() => {
    let live = true
    Promise.all(
      SUBJECTS.map((subject) =>
        loadCourses(subject).catch((error: unknown): Course[] => {
          console.warn(`No ${subject.id} course index; that part of the map shows no courses.`, error)
          return []
        }),
      ),
    ).then((lists) => live && setCourseList(lists.flat()))
    return () => {
      live = false
    }
  }, [])

  // Reading is an extra too: a missing index means no Reading anywhere. A node's own file is
  // fetched only when something shows it.
  useEffect(() => {
    let live = true
    for (const { id } of SUBJECTS) {
      fetch(`${readingBase(id)}index.json`)
        .then((response) => (response.ok ? response.json() : null))
        .then((index: unknown) => live && setReadingCounts((counts) => ({ ...counts, [id]: parseIndex(index) })))
        .catch((error: unknown) => console.warn(`No ${id} reading index; no reading links there.`, error))
    }
    return () => {
      live = false
    }
  }, [])

  // Lesson feedback that waited on the phone while the PC was off goes now, and
  // again whenever the app comes back to the front. So does the PC's copy of his progress.
  useEffect(() => {
    void sendPendingFeedback()
    void copyProgress()
    // window.document: `document` below is the map.
    const page = window.document
    const visible = () => {
      if (page.visibilityState === 'visible') void sendPendingFeedback()
      // Going away too: that is when a lesson has just been done.
      void copyProgress()
    }
    page.addEventListener('visibilitychange', visible)
    return () => page.removeEventListener('visibilitychange', visible)
  }, [])

  // The new-course entries show only when the server offers that kind; checked
  // at start and again on every change of address (opening the menu, a node).
  const canMakeCourses = useServerOffers('new-course', hash)
  const works = usePending(undefined, canMakeCourses)
  const canChangeCourses = useServerOffers('update-course', hash)

  const parts = loaded.state === 'ready' ? loaded.parts : null
  const layout = useMemo(() => parts && joinParts(parts), [parts])
  const { nodeId } = parseRoute(hash)
  // An address that names no node is the whole map.
  const focus = layout && (layout.byId.get(nodeId) ?? layout.root)
  // The file that node came from, whose folder has its courses and reading.
  const here = focus && parts && partOf(focus, parts)
  const courses = useMemo(() => groupByNode(courseList), [courseList])
  const reading = useMemo<ReadingSource | undefined>(
    () => (layout && here ? { layout, counts: readingCounts[here.subject.id] ?? {}, base: readingBase(here.subject.id) } : undefined),
    [layout, here, readingCounts],
  )
  const counts = useMemo(() => (layout ? countCourses(layout, courses) : new Map<string, number>()), [layout, courses])
  const review = useReviewQueue(courseList, courseBase)
  const screen = useMemo(() => {
    const [width, height] = size.split('x').map(Number)
    return { width, height }
  }, [size])
  const area = useMemo<Rect>(
    () => ({ left: 0, top: BAR, width: screen.width, height: Math.max(120, screen.height - BAR - PEEK) }),
    [screen],
  )

  // An address saved before its course moved on the map: put the new one in its place, so that
  // closing the lesson lands on the course.
  useEffect(() => {
    const old = parseRoute(hash)
    const found = resolveLesson(old, courseList)
    if (found && found.course.nodeId !== old.nodeId) window.location.replace(`#${lessonHash(found.course, found.lessonId)}`)
  }, [hash, courseList])

  if (loaded.state === 'loading') return <p className="status">Loading the map…</p>
  if (!layout || !focus || !here) {
    return (
      <p className="status" role="alert">
        The map could not be loaded ({loaded.state === 'failed' ? loaded.reason : 'unknown error'}). Check the connection and reload.
      </p>
    )
  }

  const route = parseRoute(hash)
  const { subject } = here
  const canMakeHere = canMakeCourses && subject.make
  const onNode = courses.get(focus.id) ?? []
  const opened = resolveLesson(route, courseList)
  const menuOpen = !!route.menu
  const reviewOpen = !!route.review
  const newCourseOpen = !!route.newCourse
  // The lesson a new course goes on from, if that is where the chat was opened.
  const from = route.from && resolveLesson({ nodeId: route.nodeId, ...route.from }, courseList)
  const progressOpen = !!route.progress

  const select = (id: string) => {
    setSheetOpen(false)
    // Selecting what is already focused re-centres on it.
    if (id === focus.id) setRefit((n) => n + 1)
    else window.location.hash = id
  }
  const openLesson = (course: Course, lessonId: string) => {
    setSheetOpen(false)
    openedHere.current = true
    window.location.hash = lessonHash(course, lessonId)
  }
  const openMenu = () => {
    setSheetOpen(false)
    openedHere.current = true
    window.location.hash = `${focus.id}/courses`
  }
  const openReview = () => {
    setSheetOpen(false)
    openedHere.current = true
    window.location.hash = `${focus.id}/review`
  }
  // From the menu, replace its address: Back from what it opens returns to
  // where the menu was opened, not to the menu.
  const menuToLesson = (course: Course, lessonId: string) => window.location.replace(`#${lessonHash(course, lessonId)}`)
  const menuToReview = () => window.location.replace(`#${focus.id}/review`)
  const menuToProgress = () => window.location.replace(`#${focus.id}/progress`)
  const progressToMenu = () => window.location.replace(`#${focus.id}/courses`)
  const openNewCourse = () => {
    setSheetOpen(false)
    openedHere.current = true
    window.location.hash = `${focus.id}/new-course`
  }
  const goDeeper = (course: Course, lessonId: string) => {
    openedHere.current = true
    window.location.hash = `${course.nodeId}/new-course/${course.id}/${lessonId}`
  }
  const menuToNewCourse = () => window.location.replace(`#${focus.id}/new-course`)
  // A course just built or changed: read the index again (the server has republished it), get its files
  // afresh, then open it where he is in it.
  const openBuiltCourse = async (courseId: string) => {
    let fresh: Course[]
    try {
      fresh = (await Promise.all(SUBJECTS.map(loadCourses))).flat()
    } catch {
      return false
    }
    const course = fresh.find((c) => c.id === courseId)
    if (course) await refreshCourse(course, courseBase(course))
    setCourseList(fresh)
    if (!course) return false
    openCourse(course)
    return true
  }
  const menuToNode = (id: string) => {
    openedHere.current = false
    window.location.replace(`#${id}`)
  }
  const closeLesson = () => {
    if (openedHere.current) {
      openedHere.current = false
      window.history.back()
    } else {
      window.location.hash = focus.id
    }
  }
  // Lesson to lesson replaces the address, so Back still goes to the map.
  const nextLesson = (course: Course, lessonId: string) => window.location.replace(`#${lessonHash(course, lessonId)}`)

  // A tunnel line on the sheet: go to that course's own node and open the sheet there.
  const showCourse = (course: Course) => {
    setSheetOpen(true)
    if (course.nodeId === focus.id) setRefit((n) => n + 1)
    else window.location.hash = course.nodeId
  }
  // "Next course" at the end of a course: its next lesson, replacing the address like lesson to lesson.
  const openCourse = (course: Course) => {
    const target = nextUp(course, readProgress(course.id))?.lessonId ?? course.lessons[0].id
    window.location.replace(`#${lessonHash(course, target)}`)
  }

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    saveTheme(next)
    setTheme(next)
  }

  return (
    <>
      <MapView layout={layout} focusId={focus.id} refit={refit} screen={screen} area={area} courseIds={courses} onSelect={select} />
      {newCourseOpen ? (
        <Suspense fallback={<p className="status lesson-loading">Opening…</p>}>
          <NewCourse
            key={from ? `${from.course.id}/${from.lessonId}` : 'new'}
            from={from}
            node={subject.make && focus.parent ? { id: focus.id, name: focus.node.name } : null} onClose={closeLesson} onOpenCourse={openBuiltCourse} />
        </Suspense>
      ) : reviewOpen ? (
        review.ready ? (
          <Suspense fallback={<p className="status lesson-loading">Opening review…</p>}>
            <ReviewView items={review.items} baseOf={courseBase} unavailable={review.unavailable} onClose={closeLesson} />
          </Suspense>
        ) : (
          <p className="status lesson-loading">Opening review…</p>
        )
      ) : progressOpen ? (
        <WhereIAm
          courses={courseList}
          reviewItems={review.items}
          onClose={closeLesson}
          onOpenLesson={menuToLesson}
          onOpenReview={menuToReview}
          onOpenCourses={progressToMenu}
        />
      ) : menuOpen ? (
        <CoursesMenu
          nodes={layout}
          courses={courseList}
          onClose={closeLesson}
          onOpenLesson={menuToLesson}
          onShowNode={menuToNode}
          dueCount={review.due}
          onOpenReview={menuToReview}
          onOpenProgress={menuToProgress}
          onNewCourse={canMakeCourses ? menuToNewCourse : undefined}
          baseOf={courseBase}
        />
      ) : opened ? (
        <Suspense fallback={<p className="status lesson-loading">Opening the lesson…</p>}>
          <LessonView
            course={opened.course}
            lessonId={opened.lessonId}
            base={courseBase(opened.course)}
            onClose={closeLesson}
            onOpenLesson={(lessonId) => nextLesson(opened.course, lessonId)}
            reading={reading}
            leadsTo={tunnelsOf(opened.course, courseList).leadsTo.map((link) => link.course)}
            onOpenCourse={openCourse}
            onGoDeeper={canMakeCourses ? () => goDeeper(opened.course, opened.lessonId) : undefined}
          />
        </Suspense>
      ) : (
        <>
          <TopBar
            making={works?.filter(unfinished).length}
            path={ancestry(focus)}
            theme={theme}
            onSelect={select}
            onToggleTheme={toggleTheme}
            onOpenCourses={openMenu}
            dueCount={review.due}
            onOpenReview={openReview}
          />
          <NodeSheet
            node={focus}
            documents={parts!.filter((part) => !focus.parent || part.document.root.id === focus.id).map((part) => part.document)}
            courses={onNode}
            counts={counts}
            open={sheetOpen}
            onOpenChange={setSheetOpen}
            onSelect={select}
            onOpenLesson={openLesson}
            onOpenCourses={openMenu}
            reading={reading}
            dueCount={review.due}
            onOpenReview={openReview}
            allCourses={courseList}
            onShowCourse={showCourse}
            onMakeCourse={canMakeHere ? openNewCourse : undefined}
            onAskChange={canChangeCourses ? (course, text) => courseMaker.askUpdate(course.id, text) : undefined}
            onSeeWorks={openNewCourse}
          />
        </>
      )}
      <UpdateBar />
    </>
  )
}
