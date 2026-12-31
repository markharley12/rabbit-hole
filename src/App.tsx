import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { MapView } from './map/MapView.tsx'
import { ancestry, joinLayouts, layoutMap } from './map/layout.ts'
import type { Layout, Rect } from './map/layout.ts'
import type { MapDocument } from './map/types.ts'
import { NodeSheet } from './components/NodeSheet.tsx'
import { unfinished } from './ai/pending.ts'
import { usePending } from './ai/use-pending.ts'
import { TopBar } from './components/TopBar.tsx'
import { MapSwitch } from './components/MapSwitch.tsx'
import { applyTheme, initialTheme, saveTheme } from './theme.ts'
import type { Theme } from './theme.ts'
import type { Course } from './lesson/types.ts'
import { SUBJECTS, courseBase, loadCourses, loadMap, readingBase } from './subjects.ts'
import type { Subject } from './subjects.ts'
import { lessonHash, parseRoute, resolveLesson } from './route.ts'
import { countCourses, groupByNode, tunnelsOf } from './courses.ts'
import { nextUp } from './lesson/progress.ts'
import { readProgress } from './lesson/progress-store.ts'
import { sendPendingFeedback } from './lesson/feedback-sync.ts'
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
// (--bar, --switch and --peek); the map only uses them to centre things, so a few
// pixels of safe-area inset either way does not matter.
const BAR = 56
const SWITCH = 52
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

type OneMap = { subject: Subject; document: MapDocument; layout: Layout }
type Loaded = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; maps: OneMap[] }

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
    // The app needs its first map; another that is missing only leaves the switch.
    Promise.allSettled(SUBJECTS.map(loadMap)).then((results) => {
      if (!live) return
      const [first] = results
      if (first.status === 'rejected') {
        setLoaded({ state: 'failed', reason: first.reason instanceof Error ? first.reason.message : String(first.reason) })
        return
      }
      const maps = results.flatMap((result, i): OneMap[] => {
        if (result.status === 'fulfilled') return [{ subject: SUBJECTS[i], document: result.value, layout: layoutMap(result.value.root) }]
        console.warn(`No ${SUBJECTS[i].id} map.`, result.reason)
        return []
      })
      setLoaded({ state: 'ready', maps })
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
          console.warn(`No ${subject.id} course index; that map shows no courses.`, error)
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
  // again whenever the app comes back to the front.
  useEffect(() => {
    void sendPendingFeedback()
    // window.document: `document` below is the map.
    const page = window.document
    const visible = () => {
      if (page.visibilityState === 'visible') void sendPendingFeedback()
    }
    page.addEventListener('visibilitychange', visible)
    return () => page.removeEventListener('visibilitychange', visible)
  }, [])

  // The new-course entries show only when the server offers that kind; checked
  // at start and again on every change of address (opening the menu, a node).
  const canMakeCourses = useServerOffers('new-course', hash)
  const works = usePending(undefined, canMakeCourses)
  const canChangeCourses = useServerOffers('update-course', hash)

  const maps = loaded.state === 'ready' ? loaded.maps : null
  // Every map's nodes together, for what does not care which map a node is on.
  const nodes = useMemo(() => joinLayouts(maps?.map((map) => map.layout) ?? []), [maps])
  // The map the address is on.
  const active = useMemo(() => {
    const { nodeId } = parseRoute(hash)
    return maps?.find((map) => map.layout.byId.has(nodeId)) ?? maps?.[0]
  }, [maps, hash])
  const courses = useMemo(() => groupByNode(courseList), [courseList])
  const reading = useMemo<ReadingSource | undefined>(
    () => (active ? { layout: active.layout, counts: readingCounts[active.subject.id] ?? {}, base: readingBase(active.subject.id) } : undefined),
    [active, readingCounts],
  )
  const counts = useMemo(() => countCourses(nodes, courses), [nodes, courses])
  const review = useReviewQueue(courseList, courseBase)
  const screen = useMemo(() => {
    const [width, height] = size.split('x').map(Number)
    return { width, height }
  }, [size])
  const top = BAR + (maps && maps.length > 1 ? SWITCH : 0)
  const area = useMemo<Rect>(
    () => ({ left: 0, top, width: screen.width, height: Math.max(120, screen.height - top - PEEK) }),
    [screen, top],
  )

  if (loaded.state === 'loading') return <p className="status">Loading the map…</p>
  if (!maps || !active) {
    return (
      <p className="status" role="alert">
        The map could not be loaded ({loaded.state === 'failed' ? loaded.reason : 'unknown error'}). Check the connection and reload.
      </p>
    )
  }

  const route = parseRoute(hash)
  const { subject, document, layout } = active
  const canMakeHere = canMakeCourses && subject.make
  const focus = layout.byId.get(route.nodeId) ?? layout.root
  const onNode = courses.get(focus.id) ?? []
  const opened = resolveLesson(route, onNode)
  const menuOpen = !!route.menu
  const reviewOpen = !!route.review
  const newCourseOpen = !!route.newCourse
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
      <MapView key={subject.id} layout={layout} focusId={focus.id} refit={refit} screen={screen} area={area} courseIds={courses} onSelect={select} />
      {newCourseOpen ? (
        <Suspense fallback={<p className="status lesson-loading">Opening…</p>}>
          <NewCourse node={subject.make && focus.parent ? { id: focus.id, name: focus.node.name } : null} onClose={closeLesson} onOpenCourse={openBuiltCourse} />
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
          nodes={nodes}
          courses={courseList}
          onClose={closeLesson}
          onOpenLesson={menuToLesson}
          onShowNode={menuToNode}
          dueCount={review.due}
          onOpenReview={menuToReview}
          onOpenProgress={menuToProgress}
          onNewCourse={canMakeCourses ? menuToNewCourse : undefined}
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
          {maps.length > 1 && (
            <MapSwitch
              subjects={maps.map((map) => map.subject)}
              current={subject.id}
              onSwitch={(id) => select(maps.find((map) => map.subject.id === id)!.layout.root.id)}
            />
          )}
          <NodeSheet
            node={focus}
            document={document}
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
