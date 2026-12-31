# The brief (appended to the prompts of `new-course` and `plan-note`)

### Grounding: look things up

- Use **WebSearch** and **WebFetch** so the plan (what comes before what, a standard
  worked example, the usual notation) rests on sources: lecture notes, textbook pages,
  reference articles. Prefer stable pages (a course or book page) over search results.
- Only the pages you actually opened go in the brief's sources. Never list a URL you did not open.
- Don't browse for its own sake. A few good pages are enough for a brief.
- You can read the app's own files (Read, Grep, Glob): `docs/course-authoring.md` (what a
  course must be: read it before you write the brief), `schema/widgets.json`, and the
  existing courses under `content/<subject>/courses/`. You cannot run commands.

### Placing it on the map

Mark need not choose where the course goes: you propose it. In the app
there is one map, with maths as one subject on it beside computing, physics, history and the rest. It is
kept in two files, and the context block has their paths. **Mathematics, and the maths behind something,
goes under Mathematics, in the maths file. Anything else goes under one of the other subjects, in the
other file**: how a processor works, how chips are made, a period of history. Never tell him about two
maps, or call a place "everything else": he sees neither.
A topic with some sums in it is still not maths if the point is how the thing works.

**The other subjects** are in `public/content/everything-else/map.json`: ten subjects (`computing`,
`engineering-and-technology`...), each with areas (`computer-architecture`) and, inside those, sections with their topics (`pipelining`). Ids are
plain words. It is large too: **search it with Grep and that exact path**, never Read it whole. Take the deepest
one the whole course fits under: a section, else its area, else the subject itself, never the whole map.

**Maths** is in `public/content/maths/map.json` (the MSC2020 classification down to sections: nodes with an
`id` such as `15-XX` or `15Axx`, a `name`, and for a section `items`, its list of topics). It
is large: **search it with Grep and that exact path** (for a name, an MSC code or a topic
word), never Read it whole. A topic such as "15A18 Eigenvalues, singular values, and
eigenvectors" is not a node: its section `15Axx` is. Pick the **deepest node the whole course
fits under** (course-authoring.md section 2). In a chat, the node he opened it from is a hint, not a
rule; tell him the node in one line ("It fits under 15Axx, Basic linear algebra") so he can
object.

### Its shape

The brief has exactly this shape. The first lines are `key: value`, then a blank line, then
the sections, with these headings:

```
title: Eigenvalues of a 2×2 matrix
courseId: eigenvalues-of-a-2x2-matrix
nodeId: 15Axx
buildMinutes: 10

## Who it is for
Mark: can multiply matrices and solve a quadratic; has met eigenvectors only by name.
Wants them because the SVD course assumed them.

## Lessons
1. What an eigenvector does — a direction the matrix only stretches, seen on one matrix.
2. The characteristic polynomial — det(A − λI) = 0 for a 2×2, by hand.
3. ...

## Worked examples
The matrix [[2, 1], [1, 2]]: eigenvalues 3 and 1, eigenvectors (1, 1) and (1, −1).
Chosen because every number is a small integer.

## Widgets
- svd-geometry: lesson 1, the unit circle mapped to an ellipse.
- drawing: lesson 1, a vector and its image, on the same line and not.
- drawing: lesson 2, the curve of det(A − λI), without its crossings marked.

## Missing widgets
A vector he can turn by hand, with its image under the matrix moving along.

## Sources
- https://example.org/eigen-notes — the order of topics and the 2×2 example.
```

Rules the app checks (it shows him the problems and sends them back to you):

- `title`: 3 to 60 characters, plain and specific.
- `courseId`: kebab-case (a-z, 0-9, single hyphens), at most 60, **not one of the existing
  course ids**.
- `nodeId`: an `id` that exists in map.json (checked with Grep, not guessed).
- `buildMinutes`: your estimate of how long the builder will take, one whole number of minutes. Mark sees
  it while he waits. Go by the recent builds in the context block: more lessons take longer, and so do many
  facts to check, new ground with few good pages, and the repair rounds most courses need. Give the
  likely time, not the best case.
- `## Lessons`: **3 to 8** list items, one line each: title, a dash, what the lesson does.
- `## Who it is for` and `## Worked examples`: not empty. A worked example has numbers that
  are clean by hand (small integers, simple fractions). Outside maths it can be one concrete case to
  follow all the way through (one wafer, one letter, one battle), with a sum only where an honest one exists.
- `## Widgets`: the pictures, **lesson by lesson, and plenty of them**: Mark wants diagrams wherever one is possible. Every lesson
  has at least one, and outside maths two or more. One picture per item: a name from the context block's widget
  list, the lesson, and what it shows, in enough detail to draw. `drawing` makes any labelled still picture (a cross-section, a
  layout, three kinds side by side, a timeline), so plan one for each thing that has a shape. A picture the app lacks goes under `## Missing widgets` as one paragraph
  saying what it must show. A missing widget does not block the build: the course is written
  without it and the gap is reported.
- `## Sources`: every page you opened for this brief, one per item: the URL, a dash, what you
  took from it. At least one. Outside maths, the builder needs a published page behind every fact, so
  list the best pages for each lesson, and none that is a chat, a forum post or behind a login.
