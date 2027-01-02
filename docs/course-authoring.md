# Writing a course

The contract for any session (human or agent) that writes or changes course content. It is
also the context the "new course" session will be started with (ROADMAP.md stage D). If this
file and the validator disagree, the validator is right and this file needs fixing.

Read [seed-context.md](seed-context.md) section 2 first: it is the learner's own spec of how
he wants to be taught, and every screen must obey it.

## 1. What a course is

A folder of JSON files, complete on its own: **the learner can finish it with no AI and no
network.** AI is for questions and for marking that code cannot do; it is never needed to get
from one screen to the next.

```
content/maths/courses/<course-id>/
  course.json          title, summary, the map node it hangs on, sources, lesson order
  <lesson-id>.json     one per lesson: screens ("blocks"), shown one at a time
  cheatsheet.json      optional: the formulas the course uses (section 9)
  facts.json           every fact and its page; needed outside maths (section 14)
```

- `<course-id>` equals `course.json`'s `id` (kebab-case). `nodeId` is an id in
  `public/content/maths/map.json` (an MSC code such as `15Axx`, or a slug). Several courses
  may hang on one node.
- Schemas: `schema/course.schema.json`, `schema/lesson.schema.json`, `schema/cheatsheet.schema.json`.
  Widgets: `schema/widgets.json`. Read them before writing.
- A finished course is the example to copy: `content/maths/courses/least-squares-to-the-pseudo-inverse/`.

## 2. Where it goes on the landscape

Pick the **deepest map node the whole course fits under**. Search `map.json` by name, MSC
code and topic (`items`). If the course spans two sections of one subject, hang it on the
subject (outside maths: several sections of one area, hang it on the area). A course that is mainly about one section goes on
that section, even if a lesson touches a neighbour. A course can be moved later: `npm run courses:move` lists the ones made on
this PC and moves them, and progress, review dates and old lesson addresses follow, because they go by the course's id. Say in `course.json`'s `summary` what it covers in plain words, with both the short
and the long form of a name ("singular value decomposition (SVD)") so search finds either.
Never edit `map.json`.

The app shows one map, kept in the files that `schema/subjects.json` lists: maths has its own, the other subjects share
`everything-else` (subjects, areas, sections). A course goes in the folder of the file its node is in: `content/<file's id>/courses/`. This contract is written for maths; section 14 says what is different where `subjects.json` has `facts: true`.

## 3. Before writing: research and sources

- **Nothing from recall alone.** Every definition, theorem and worked number rests on a
  source you opened in this session (a textbook page, lecture notes, a reference article) or
  on a computation the validator repeats. List each in `course.json` `sources` with what was
  taken from it. A URL you did not open does not go in.
- Numbers come from one small worked example per lesson, held in the lesson's `data`. Every
  answer key is re-derived from `data` by sympy (section 5). Choose examples whose arithmetic
  is clean by hand: small integers, answers that are integers or simple fractions.
- If the learner has state (what he has done, his slips), start from it: reuse numbers he has
  already computed, so the first screens feel within reach.

## 4. The shape of a lesson

Three to eight lessons per course; four to ten screens per lesson (the schema allows twelve).
A lesson has one idea and ends on something the learner worked out himself.

Three kinds of screen: the **step** below (one task, a typed answer), a **text** screen, and the
two quiz screens, **choice** (pick the right option) and **order** (put the lines in order),
for what a typed number cannot test (section 12). Quizzes support the worked problems and never
replace them: a maths lesson has at least one step, and at most half its screens are choice or order.
Aim for 0 to 2 a lesson.

The main screen is a **step**: one task. In order it gives:

| Part | Rule |
| --- | --- |
| `define` | Every term the step uses for the first time, before it is used. At most three. |
| `why` | One or two sentences: why this step matters. Not a summary of the step. |
| `prompt` | Exactly one task, doable on paper in a few minutes. Say the form of the answer if it is not obvious. |
| `widget` | A picture, wherever one can show what the step is about (section 6). |
| `answer` | Typed fields with exact keys, a `verify` expression, and `slips` (section 5). |
| `hints` | Exactly three: a nudge; a narrower nudge; a worked fragment. The first two must not contain the key. Never the answer first. |
| `check` | How he can verify his own answer before sending it (a dot product that should be zero, a value to substitute). Give one whenever such a check exists. |
| `solution` | Shown once he is right: what the result means. Short. |
| `next` | The one next action, as the button will say it. Never a choice. |

A **text** screen is only read. Use it rarely: to set a scene, or for a result too long to
derive here. In a course that rests on facts, one opens most lessons. Code appears only in a lesson's `sideQuest`, never in a step.

Writing rules: short sentences; he reads on a phone. Maths in `$...$` (KaTeX, strict). No
raw HTML. Links: `https://…`, `lesson:<lesson-id>`, `node:<node-id>`. Plain, specific titles
("Dependent columns: many best fits"), no cleverness; a lesson's title at most 34 characters, or a phone cuts it off. Do not praise.

## 5. Answers the app can check

Answers are typed, and checked on the phone with no model.

- A field's `key` is exact, in the answer grammar: integers, fractions (`3/5`), decimals,
  `sqrt(15)`, `^`, and single-letter variables listed in `vars` (`5m^2 - 12m + 9`).
- `matrix: [rows, cols]` lays fields out as a matrix; several unlabelled fields are a column
  vector; labelled fields (`"label": "$c$ ="`) are separate values.
- `verify` is an expression over the lesson's `data` that must equal the key. Its whole
  vocabulary is the `FUNCTIONS` table in `tools/validate_courses.py`: `sqrt tr pinv rank det
  sq unit dot entry eye eigs sv rsv lsv nullvec expand solvefor argmin vec`, plus `+ - * / ^`
  and the data names. **Write `verify` from the question, not from your key**: it is the
  independent check that catches a wrong key.
- `accept`: `negated` when either sign is right (a residual as fit − data, a singular
  vector); `multiple` when any non-zero multiple is right (a direction). Say so in
  `acceptNote`.
- `slips` name the mistakes worth catching, so the reply is precise instead of "wrong":
  `symmetric` and `transpose` (matrix answers), `scaled`, `swapped`, `sign`, and `known` (one
  specific wrong value and what causes it). For each step ask: what are the two or three
  likeliest wrong answers, and which slip of arithmetic produces each? Mark's own are in
  seed-context.md section 4: transposed rows, a non-symmetric AᵀA, sums, a factor not applied
  to both terms, sign conventions.

If a task cannot be checked this way (a proof, an explanation), split it into checkable
pieces (a dimension, a count, a specific vector), or make it a text screen followed by a step
that tests the consequence.

## 6. Pictures

**Draw a lot.** The learner asked for "loads of diagrams, whenever it's possible". For every screen ask first
"what would I sketch on paper to explain this?", then put that on the screen. Outside maths, at least
half of a lesson's screens carry a picture, and most should; in maths, every lesson has at least one. A thing
that has a shape is shown before it is described: a lesson about transistors opens on a drawing of one. The
app sends a new course back once if it is short of pictures.

A picture goes in the `widget` of a step, text, choice or order screen, or of a step's `check`, as
`{ "name": ..., "caption": ..., "params": ... }`. Choose by what has to be seen:

| To show | Use |
| --- | --- |
| What something looks like: a cross-section, a cutaway, a layout, a map of parts | `drawing` |
| Kinds side by side, before and after, a thing being built up layer by layer | `drawing` with `frames` |
| Something that moves, grows or happens over time: a plate, a valve, an orbit | `drawing` with a `slide` |
| The same, with something measured as it goes: pressure in a beating heart, height and speed of a ball | `drawing` with a `slide` and `traces` |
| Timing, sizes to scale, a count of things | `drawing` |
| How one quantity depends on another; what happens if it grows; values over time | `graph` |
| What passes through what, in which order | `box-diagram`, with `steps` |
| What is joined to what, and what happens if a link goes | `network` |
| What chance looks like: one draw against a thousand | `chance` |
| What something sounds like: two notes that blend, beat or grate | `notes` |
| What a circuit of gates does as he flips its inputs: gates, adders, a bit of memory | `logic` |
| What the order of steps can do when cores or threads share memory; who holds a cache line | `cores` |
| What a cache, a TLB or a branch predictor holds after each request, and which requests miss | `lookup` |
| Which bars of a frame are pulled and which pushed, as the load moves | `truss` |
| Numbers he can move: a fit, a matrix, a descent, a spread | the maths widgets |

Rules for all of them:

- **It must earn its place**: he can see something in it that the words alone leave hard. No decoration, and no picture
  made only to have one: a lone arrow with a question on it, or continents as three ovals, shows nothing. Leave the screen without.
- **Let the question be about the picture** where you can: "which stripe formed at the same time as X?" makes him read it.
- **It must not give the answer away.** On a question, draw the situation, not the result: the first three
  rows of a pattern, the block before it is cut, a "?" where the answer goes.
- **It states facts.** Outside maths, what a picture shows (what touches what, what is inside what, which is
  bigger) needs a page like any sentence (section 14). Say in the caption when it is not to scale.
- Same thing, same tone and same name, all through the course. The caption says what to look at.

Content may only name widgets in `schema/widgets.json`, with params that match the schema there. Content never
contains code. If a picture needs something no widget can do, leave it out and say in your report what is missing.

### drawing

Shapes and labels on a picture 320 units wide, `height` high, **y downwards**. Copy from the examples in
`tools/tests/fixtures/drawings.json`: a transistor off and on, three kinds of transistor in depth, memory cells, a
layer being etched, a volcano. The CPU course (section 14) has seventeen more: timelines, counts, bars to scale.

```
{ "alt": "What it shows, for someone who cannot see it.", "height": 150,
  "parts":  [ { "id": "gate", "name": "Gate", "say": "What a tap on it says." } ],
  "frames": [ { "name": "Off", "say": "..." }, { "name": "On", "say": "..." } ],
  "shapes": [ { "kind": "rect", "x": 20, "y": 80, "w": 280, "h": 60, "tone": "grey" },
              { "kind": "rect", "x": 110, "y": 40, "w": 100, "h": 40, "tone": "red", "part": "gate" },
              { "kind": "line", "points": [[100, 95], [220, 95]], "arrow": "end", "tone": "blue", "in": [2] } ],
  "labels": [ { "text": "Gate", "at": [160, 60], "part": "gate" },
              { "text": "Current", "at": [270, 40], "to": [215, 95], "in": [2] } ] }
```

- **Plan it on a grid first**: write down each thing's left, top, width and height, then the labels. You cannot
  see the result, so do the sums. Later shapes cover earlier ones.
- `rect`, `ellipse`, `polygon`, `line` (`arrow`, `dash`, `thick`; `curve` smooths a polygon or a line), and `block`, a solid
  box seen from the front, above and right, for a thing whose depth matters. `repeat` draws a grid of copies.
- **Label what matters, on the picture**, with the words the lesson uses. A label is about 6.6 units a
  character wide and 14 high. It sits wholly on its shape, or outside with `to` pointing at it.
- `parts` when there is something to say about each piece; `frames` when the point is what changes: keep what
  does not change in the same place, and give only the changing shapes an `in`.
- `slide` when the point is movement: `"slide": { "label": "time", "from": 0, "to": 6, "unit": "million years" }`, and on each shape or
  label that moves `"stops": [ { "x": 288 } ]`, the numbers that differ when the slider reaches its end (more stops for a path that bends;
  sizes and points can change too, so a chamber can fill and a valve can open). He drags it or presses Play. Look for the one thing in a course that is
  best seen moving, and give it this. The examples `seafloor` and `orbit` are in the same file. Not together with `frames`.
- `traces`, with a `slide`, when something is measured while the thing moves: strips under the picture, each with up to three curves
  over the slider's range, and one marker that goes along all of them. A chamber squeezes while its pressure rises and its volume falls.
  Each curve is `points`, `[slider's number, value]`, from one end of the slider to the other. Put curves he should compare in one strip.
  The picture and the curves must agree at every place. `bare` for a sketch without values. The values are facts, or say they are made
  up. The example is `throw`.
- Four to twelve shapes is usually plenty. Simplify as a textbook does; two simple drawings beat one crowded one.
- The validator refuses a drawing with something outside the picture, a shape wholly covered, labels that
  overlap, cross an edge or have a line through them, and a label that points at nothing or at the wrong part.

### graph

Curves on round axes that he can work: sliders change the formulas, a line moved along x reads the values off. Use it when the
point is a relation ("the further out, the slower"), a level reached over time, or two things compared. It is the one picture
outside maths where he can try "what if", so a course about quantities should have at least one, with a question that makes him
use it. Examples: `tools/tests/fixtures/graphs.json`.

```
{ "alt": "...", "x": { "label": "minutes", "min": 0, "max": 60 }, "y": { "label": "temperature (°C)", "min": 0, "max": 100 },
  "curves": [ { "name": "drink", "tone": "red", "y": "r + (90 - r)*exp(-x/20)" }, { "name": "room", "tone": "blue", "y": "r", "dash": true } ],
  "sliders": [ { "id": "r", "label": "room", "min": 5, "max": 35, "step": 1, "start": 20, "unit": "°C" } ],
  "trace": { "start": 10, "step": 1, "unit": "min", "yPlaces": 0, "yUnit": "°C" } }
```

- A curve is a formula (`y`) or `points`. Formulas use `x`, the sliders' letters, `pi`, `+ - * / ^`, `sin cos exp ln sqrt abs min max`;
  write every `*`. Choose the range so that the shape shows.
- **Values over many powers of ten**: give `y` a `powers` with the unit (`"y": { "label": "drain current", "min": -12, "max": -3, "powers": "A" }`).
  The curve is then the power of ten, and the axis and the trace show 1 pA, 1 nA, 1 µA. `""` for no unit gives 10³. Leave `yUnit` and `yPlaces` out.
 
- **A curve is a claim.** Outside maths a formula needs a page like any sentence, and so do points; if the shape is only sketched or
  the numbers are invented, the caption says so.
- Do not leave the answer readable when the question is a sum: ask for a value outside the sliders' range, or for why.
- The validator refuses a curve that leaves the picture for some place of a slider, so set the axes for the extremes.

### network

Places joined by links. He taps two places and sees the shortest way and its cost; he taps a link to cut it and the way changes, or there is none.
Good questions sit on it: "which one link cuts the network in two?", "how many can fail before A cannot reach C?". Place each box by its
middle on a picture 320 wide, 30 high and 6.6 a character plus 12 wide; keep other links from running behind it. `cost` on every link, with a `unit`, when
the ways differ in time or distance. If the question can be read straight off by tapping, ask for the reason instead.
Example: `tools/tests/fixtures/networks.json`.

### chance

He draws at random, once or many times, and sees the tally beside the true chances. For dice, genes, samples, the next word of a language model. It is there to
be felt: ask first what ten draws will look like, or how far off a hundred can be, then let him try. A key must never depend on what he happens to draw.
`hidden` when he is to judge the chances from the draws. `temperature` makes the weights scores. Example: `tools/tests/fixtures/chances.json`.

### notes

Notes he taps to hear, alone and together; two sounding at once show their ratio and how far apart they are, and `wave` draws what they add up to.
On a screen that has a picture already, give the same params as `"sound"` in its `widget`, beside `name` and `params`: the notes then sit under the picture.
A lesson about sound without one leaves out the thing itself. Ask first, then let him listen: "will these two blend or grate?", "how fast will it beat?".
`slider` puts one note's pitch in his hand (beats slowing to nothing as it meets the other); `play` gives buttons for chords, or with `inTurn` for a scale (`seconds` holds each note longer, to compare two close ones); a note only a button needs gets `noKey`;
`pureSwitch` lets him take the overtones away. `hidden` when he is to judge by ear, and then name the notes so that they do not tell; the slider's `readout` still shows its own pitch.
Phones: a pure tone below 200 Hz is hardly there, so give low notes overtones. He may be somewhere he cannot listen, so **a typed answer must
follow from the numbers in the question**, never from hearing alone, and the screen must still make sense in silence. How rough or pleasant something
sounds differs between people: say "most listeners", with a page for it. Examples: `tools/tests/fixtures/notes.json`.

### logic

A circuit of gates that works: he taps an input and every wire follows, the live ones coloured. Place the parts on a grid (`cols` 3 to 5, `rows` 40 high,
half rows allowed); the wires find their own way, and the validator says which part to move when one would lie on another. Leave an empty column or row
rather than crowd. `table` gives a truth table whose rows fill in as he tries them: ask him to predict a row first. `read` shows wires as a binary number,
with `signed` for two's complement. `adder` is a full adder as one box, for chains; build it from gates on an earlier screen. Gates that feed each other
remember: start such a latch in a setting where it holds. It gives every output away, so ask what no single tap shows: which setting makes both
lamps 1, which gate could go, why the last carry comes last. `delay` makes a flip travel one
gate at a time as he presses Step, and counts the steps: for how long a carry takes, or a glitch. An `adder` box is one step, so say in the caption what a step is. Examples: `tools/tests/fixtures/logic.json`.

### cores

Two or three cores that run short programs over one memory. He chooses which core steps next, and sees registers, memory and, if asked for, each
cache's copy of a line by the MESI rules (`caches`) or a store buffer per core (`buffers`), with a sentence for what each step did. `add` and `swap`
are atomic; everything else is one plain step. `watch` names the registers and cells that make an ending, and `endings` says how many there are, so
that he hunts for them all: the validator tries every order and refuses a wrong count. Keep programs to six lines or so, and a line to 16 characters
with two cores (10 with three), or it wraps. It does the running, so ask what running does not hand over: the fewest steps to a bad ending, which line to make
atomic, how many trips a given order costs. Cells with the same `line` show false sharing. A thread is a core here: name them "Thread A" where that is
the point. Real cores also reorder loads, and their caches differ (MOESI, MESIF): say so where it matters. Examples: `tools/tests/fixtures/cores.json`.

### lookup

A small table of hardware, asked one request at a time. Before each he calls it: hit or miss (`keeps: "blocks"`, a cache or a TLB), or a right or a wrong
guess (`keeps: "guesses"`, a branch predictor). Then the table changes, with a sentence for what happened. `tables` holds up to four designs to try on
the same run (1 way against 2, no history against two outcomes): the whole-run counts stay on the screen, so he can compare them. With `blocks`, a block
goes to set (number mod `sets`) and the one used longest ago makes room; give `block` in bytes when `run` holds addresses, and `item` names a page or a
line. With `guesses`, entry (`at` XOR the last `history` outcomes) mod `entries` holds a counter of `bits` bits, and its top bit is the guess. Give each
table its `count`: the validator counts too, and refuses a wrong one. Keep a run to 8 to 16 requests. It does the running, so ask what running does not
hand over: which request would be the first to miss with one way fewer, why two lines fight, which pattern no counter learns, a run that
defeats the better table. Real parts differ (replacement that is only nearly longest-ago, tags, several history lengths): say so where it matters. Examples:
`tools/tests/fixtures/lookup.json`.

### truss

A frame of straight bars and pins that works out its own forces. He taps a joint to move the load and every bar turns blue (pulled) or red (pushed), thicker
for more, and a tapped bar says its force. Draw it to scale, since the forces follow from the angles. Joints are single letters, bars are pairs, and
there are twice as many bars as joints less three, all in triangles; the validator refuses one that would fold. The weight of the bars is left out: say so.
It gives the answers away, so ask what they show: which bar changes from pulled to pushed as the load crosses, which carries nothing, why the middle
of the lower edge works hardest. Example: `tools/tests/fixtures/trusses.json`.

### box-diagram

Parts joined by arrows, for how a machine works together or what a process does in what order. Six to nine boxes read well on a phone; twelve is the
limit. Lay them out so that the main path runs through neighbours, give `steps` when order matters, and
let every `say` name what the part does and not only what it is. Its text is plain, with no Markdown.
Examples: `tools/tests/fixtures/box-diagrams.json`. Do not use boxes for a thing that has a shape of its own: draw it.

## 7. Checking your work

```
npm run validate
```

It must end with every course valid. It checks the schemas, that the node exists, widget
names and params, every key against `verify` with sympy, that listed slips are not right
answers, that hints one and two do not give the key away, and that links resolve. Fix the
content, never the validator, unless the validator is provably wrong (then say so and stop).

Then read the course once as the learner: is every term defined before use; does each step
have one task; does each `next` say what happens next; would the first screen make him feel
capable?

## 8. What a course-writing session may touch

Only `content/<field>/courses/<its-course-id>/`, and `content/<field>/resources/<node-id>.json`
for the node it hangs on (section 10). Not `schema/`, `tools/`, `src/`, the map, or another
course. Leave the result uncommitted for Mark to look at unless told otherwise.

## 9. The cheat sheet

An optional `cheatsheet.json` beside `course.json` (`schema/cheatsheet.schema.json`). The
lesson shows it as a dock tool, marking the items of the lesson he is on; he adds his own
lines under "My notes", on his device, so nothing he types is ever in this file.

```
{ "format": 1, "sections": [ { "title": "Least squares", "items": [
    { "id": "normal-equations", "name": "Normal equations",
      "formula": "$A^\\mathsf{T}A\\,x = A^\\mathsf{T}b$",
      "when": "To find the best fit. There is exactly one best line when $A^\\mathsf{T}A$ is invertible.",
      "lesson": "normal-equations-from-your-points" } ] } ] }
```

- **Only what the course derives or uses.** Every formula is in one of its lessons. Nothing
  "while we are here"; a cheat sheet that grows past what he has met is a second course.
- **The course's own notation, exactly** (`A^\mathsf{T}`, `\|r\|^2`, `\sigma_{k+1}`), copied from the
  lessons, so the sheet looks like the screen he came from. Name a thing as the lesson does.
- 1 to 8 sections, 1 to 10 items each; aim for 10 to 16 items in all, in 3 to 5 sections. He
  gets overwhelmed by long lists.
- `name`: plain words, at most 50. `formula`: Markdown with KaTeX (strict, like lessons).
  `when`: one sentence, at most 200, that says when to reach for it, not what it is called.
- `cue` (optional, at most 160, Markdown): what the **front of a review card** shows besides `name`.
  Review shows a formula card as `name` plus `cue`, then the formula, with `when` under it on the
  back, so the cue must say WHAT to recall without containing the formula or a line that nearly
  states it ("The residual of a fit, in terms of $A$, $x$ and $b$", not "Data minus fit"). For an
  item that belongs to one worked example, say which example. The cheat sheet tool does not show
  `cue`. Write one for every item.
- `lesson`: the lesson that derives it, when there is one. The validator checks it is one of the
  course's lessons.
- The validator checks the schema, that item ids are unique, and the Markdown as for lessons;
  the app's `src/lesson/content.test.ts` typesets every formula in strict KaTeX.
- The published `index.json` gets `"cheatsheet": true` for a course that has one. That flag is
  written by `--publish`; never put it in `course.json`.

### Tunnels to other courses

A tunnel joins two rabbit holes. Optional in `course.json`, at most 5:
`"tunnels": [{ "to": "<course-id>", "kind": "needs", "why": "One sentence, at most 160." }]`.

- `needs`: do that course first. Add it only for a **real prerequisite**: this course uses
  something from there without teaching it again (the PCA course uses the SVD and Eckart–Young
  from the least-squares one). If the learner could follow without it, it is not a `needs`.
  `needs` links may not form a loop; the validator checks.
- `related`: the same idea shows up there. Use it sparingly; one or two are plenty.
- `to` is another course in the same field; no repeats. Only the earlier course is named by the
  later one: "leads to" is worked out by the app from other courses' `needs`, so never write it.
- The app shows them as quiet lines on the node sheet ("Builds on", "Leads to") and offers the
  next course after the last lesson. A needed course that is not finished never blocks starting.

## 10. Reading for a node

Outside links belong to a **map node**, not to a course: `content/<field>/resources/<node-id>.json`
(`schema/resources.schema.json`). The lesson shows them as the Reading tool (the course's node and
its ancestors, nearest first), and the node's sheet shows its own. Other courses on the node, and
courses not written yet, get them for free.

```
{ "format": 1, "nodeId": "15Axx", "resources": [ {
    "id": "strang-1806-lecture-16", "title": "...", "by": "...",
    "kind": "video", "url": "https://...",
    "about": "What it is, one sentence.", "use": "When to reach for it, one sentence.",
    "free": true, "checked": "2026-11-15", "topics": ["least squares", "projection"] } ] }
```

- **Every URL was opened in this session and confirmed to be what the entry says.** The
  validator never fetches (it runs offline on every build), so `checked` is your word: the ISO
  date you opened it. A URL you could not open is not listed; say so in your report instead.
- Prefer **stable landing pages** (a course or book page, a lecture's page) over deep links,
  files that move, or search results. HTTPS only.
- A resource belongs to the **deepest node it fits**. A general linear algebra book goes on the
  linear algebra node, not on the section a course happens to hang on.
- `use` names the **topic**, not a lesson of one course ("When the SVD itself feels shaky", not
  "in lesson 4"): the file belongs to the node, and other courses will hang there.
- `about` and `use` are your own sentences. **Never copy text from the source**: summarise.
- `free` is `false` for anything behind a payment, even if part is free (say which part in `about`
  or `use`). `kind` is one of video, book, notes, article, course.
- `topics`: 1 to 6 short tags. 1 to 30 resources per file. Keep the list short enough to read on a phone.
- The validator checks the schema, that the file is named after `nodeId`, that the node is on the
  map, unique ids, https, and that `checked` is a real date that is not in the future.

## 11. Steps for spaced review

A step may carry `"review": true`. Once the learner has solved it (or been shown its answer) it
comes back in the app's Review after 1, 3, 7, 16, 35, 90 days, answered again from scratch. The
app's cheat-sheet formulas come back too, as recall cards, with no work from you.

- **Mark 1 to 3 steps per lesson**: the ones that are a skill worth still having in a month
  (build AᵀA, solve the normal equations, find a singular value), not the warm-up and not the
  last link of a derivation.
- **The prompt must stand on its own screen.** A review step is shown alone, with a clean
  record. Read its `prompt` as if nothing came before: if it says "with this A" or "using v1"
  and the matrix or vector is not written in the prompt, do not mark it. Do not rewrite a prompt
  to make it eligible without re-deriving its key and checking its hints.
- A step whose point is a widget interaction is a poor choice; the review screen does show the
  widget, but nothing checks that the prompt can be answered without it (the validator has no
  rule for this: nothing in a step says reliably).
- Its `next` label is shown on the review screen's button, so a label that names the next step
  ("Now Aᵀb") reads oddly there. Prefer steps whose `next` still makes sense, but do not rewrite.
- Nothing else changes: the schema allows `review` on steps only, and `--publish` lists the marked
  steps in the course's entry in `index.json` (`review: [{lesson, step}]`), not in `course.json`.

## 12. Quiz and puzzle screens

A **choice** is one question with two to five options, answered by tapping a row or **by tapping the picture**; a **sort** is
three to six cases to put into two or three groups; an **order** is three to seven lines to put
in sequence. All keep the step's record (attempts, hint, shown), are checked on the phone with no
model, and can be marked `"review": true` (section 11).

**Use one when a typed number cannot test the idea:**

- which statement is true, or which object could exist ("which of these could be $A^\mathsf{T}A$?");
- why a step is valid ("what is $r$ perpendicular to?"), with the wrong reasons as the options;
- what stays the same and what changes (tick every one);
- the order of a proof, a derivation or an algorithm (order);
- which kind each of several cases is, or what happens to each (sort: never the same choice on one screen after another);
- where something happens, or which piece does it (a choice on the picture).

**Ask for thinking, not for what is still in view.** The best questions put the idea to a new case: what would happen if,
why does this place have none, which of these cannot be, what is wrong with this. Weak ones, all seen in earlier courses:

- a fact the screen before has just stated or labelled ("which layer is liquid?" after a picture that says so);
- a prompt that says the answer in other words ("the plates slide past each other: which kind is it?");
- the same question on the next screen with another example. Put the cases in one question, or change what is asked;
- who said it, on what date, what share: a detail nobody needs in a month. Keep it, if at all, in a `say`.

**Keep the question short.** At most about 45 words, and one thing to find; two only when the second follows from the first. A set-up
longer than that belongs on the text screen before, or in the picture. A text screen has about 80 words and one idea: a second idea gets
its own screen, or waits for the question that needs it. The shape to avoid is four sentences of numbers and
then two questions run together.

**Mix the kinds.** Outside maths, no more than half the questions are numbers to type. Where a sum only repeats a multiplication, ask
what it shows instead.

**Count without doubt.** "The 3rd time it is sent" and "the 3rd resend" are different numbers. Say which one is the first, and
read each question once as someone who takes it the other way.

And **teach before you ask**: a question he could only answer if he already knew is a guess. The idea comes first, on a text
screen or in the step's `define` and `why`; the reply to an option adds to it.

**Do not use one** when a number would do (make it a step, which also checks the arithmetic he slips
on); for a definition to be recalled with no reasoning; to pad a lesson; or for a question whose
wrong options are silly. A wrong option nobody could believe teaches nothing.

### choice

```
{ "type": "choice", "id": "which-could-be-ata", "title": "...", "why": "...",
  "prompt": "The question.", "widget": { ... },
  "options": [ { "id": "symmetric", "text": "...", "correct": true,  "say": "Why this is right." },
               { "id": "unequal",   "text": "...", "correct": false, "say": "The misconception it catches." } ],
  "multiple": false, "shuffle": true, "hint": "One nudge.", "solution": "...", "review": false, "next": "..." }
```

- `widget` is the picture: give one wherever it helps (section 6). `title`, `why`, `widget`, `hint`, `solution`, `multiple`, `shuffle`, `review` are optional. `multiple`
  true means "tick every right one" (at least one correct, at least one wrong); otherwise exactly one
  is correct. `shuffle` is on by default; turn it off only when the order carries meaning.
- **Every option has a `say`.** For a wrong option it names the misconception precisely and, where
  the lesson has the numbers, shows the check ("$r \cdot b = \frac32$, not 0"). It is shown when that
  option is picked wrongly, and for every option once the question is done, so write the `say`s to be
  read together, as a list: "A. Right. ..." then "B. Not this one. ...".
- **Each distractor is a real misconception**, one he could hold: a slip from seed-context.md section 4
  (a non-symmetric $A^\mathsf{T}A$, a transposed factor), a near-by true statement that answers a different
  question ($\lambda$ for $\sigma$), or a result that is true of something else. Not a joke, not "none of
  the above", not an option that is wrong only by being longer or vaguer.
- Options of one length and shape, so the right one cannot be picked by looking. The right one tends to come out longest, as it
  carries its reasons: move those to its `say`. The app sends a new course back once for this. Texts must differ.
- The prompt asks one thing, in the positive ("which could be", not "which could not be").
- `multiple`: the app says how many of his ticks are right, and gives the `say` of each wrong tick. It
  never says which unticked options are right.
- What he is told: after two wrong tries "Show the answer" appears; it is never shown unasked. One `hint`
  at most, a nudge toward the idea, never the answer.
- Add nothing the lessons do not already establish. Use the course's own notation and numbers.

**On the picture**: give every option a `part`, and the screen a `drawing` with exactly those `parts`. He taps the place, and no
rows are shown; the `text`s, short and plain ("The left chamber"), appear with the `say`s once he has answered. The best use of a
picture there is: "where is the satellite fastest?", "which valve is shut now?", "tap the step that waits". Do not label a
part with its answer, make each at least 24 units across, and use no `frames` (a `slide` is fine). The parts' own `say`s are not shown here.
Letters `A`, `B`, `C` as labels help when the parts look alike.

### sort

```
{ "type": "sort", "id": "rock-or-ice", "title": "...", "why": "...", "prompt": "What decides the group?", "widget": { ... },
  "groups": [ { "id": "rock", "name": "Rock" }, { "id": "ice", "name": "Ice" } ],
  "items": [ { "id": "mars", "text": "Mars", "group": "rock", "say": "Why it belongs there." }, ... ],
  "hint": "...", "solution": "...", "review": false, "next": "..." }
```

- Cases he has **not been told the answer to**, that the lesson's idea decides. Include one that looks as if it belongs elsewhere.
- Group names stand side by side on a phone: at most 20 characters, one or two words. Every group gets an item, and the split is not
  half and half every time.
- A wrong Check says how many are right and marks the first wrong one. Every `say` is shown at the end, so write them to be read together.

### order

```
{ "type": "order", "id": "order-the-proof", "title": "...", "why": "...",
  "prompt": "What is being ordered.", "widget": { ... },
  "items": [ { "id": "take-b", "text": "..." }, { "id": "null-space", "text": "..." }, ... ],
  "fixed": ["take-b"], "say": { "null-space": "A nudge for when this line is the first out of place." },
  "hint": "...", "solution": "...", "review": false, "next": "..." }
```

- **List `items` in the correct order**; the app shuffles them (never into the correct order).
- **Exactly one valid order.** Lines the checker cannot tell apart are not supported: it marks the
  first line from the top that is not where you wrote it. Test your puzzle: could any two lines swap and
  still read as a proof? If so, rewrite the lines so each uses something the one above it gave ("add the
  dimension of the span to that"), or drop one of them. The validator can only check that the texts differ.
- Three to seven items. `fixed` lists lines shown already in place (the first or last, given), at least
  three stay movable. `say` is optional, per item id: the nudge shown when that line is the first one out
  of place (a good one asks "what must come before this?"). Without it he sees "The line marked is not
  where it belongs yet." The app marks one line only: a hint, not the answer.
- After three wrong tries "Show the answer" appears; it is never shown unasked.
- Lines are Markdown (maths in `$...$`); one short sentence each, so they fit a phone row.

### Review

Marked quiz screens come back in review like steps: from a clean record, with a fresh shuffle, graded
the same way (right first time and no hint is good; right after a wrong try or the hint is hard; shown is
again). The prompt, the options and the lines must make sense alone: put every number in the screen
itself, not "the matrix above".

### What the validator checks

The schema; ids unique; choice: one correct option (or at least one when `multiple`), at least one
incorrect, distinct texts, and on a picture the same parts as options; sort: real groups, all used, distinct texts; order: `fixed` and `say` name real items, three movable, distinct texts; every
Markdown string; widgets; the lesson rules (in maths one step at least, quizzes at most half). It cannot check
that distractors are good or that the order is unique: that is for the author and the reviewer.

## 13. Short courses, made from a note

A course made from a note (a summary of a chat he had elsewhere; ai-sessions.md section 11) is
for five spare minutes in an evening. Everything above holds, except:

- **At most 5 screens in every lesson**, and 3 is fine. The server counts them and sends a longer
  lesson back. If an idea needs more, it is two lessons.
- **The first screen recaps.** In lesson 1 it recalls what the chat covered, in two or three
  sentences and with the chat's own example, on a `text` screen or as a `choice` he can answer
  from memory. In a later lesson it recalls the one result that lesson needs. Then he works.
- **Every lesson stands alone** after a week away: repeat the numbers it uses, and end on something
  he worked out himself.
- Outside maths the note is not a source: a recap may say what the chat covered, but a fact in it needs a page (section 14).
- Recap only what the note says. Where the chat stopped, the course goes on: most of it is new.

## 14. Courses that rest on facts

In maths, sympy proves an answer. In a subject with `facts: true` in `schema/subjects.json` nothing can prove
that a CPU works as the lesson says, so the course lists every fact it states with the page that says it, in
`facts.json` (`schema/facts.schema.json`). The learner sees the list as the lesson's Sources. The example to
copy is `content/everything-else/courses/how-a-cpu-runs-a-program/`.

```
{ "format": 1,
  "sources": [ { "id": "dis-devices", "title": "11.2 Storage Devices", "by": "Matthews, Newhall and Webb, Dive into Systems",
                 "url": "https://...", "checked": "2026-12-28" } ],
  "facts": [ { "id": "storage-speeds", "claim": "On a typical workstation, main memory answers in about 100 ns.",
               "sources": ["dis-devices"], "at": "Table 1", "asOf": "2020",
               "used": [ { "lesson": "caches", "screens": ["the-long-wait"] } ] } ] }
```

- **Find the page first, then write the screen.** Open it in this session and read the sentence that says it.
  `checked` is the day the page was read. If no page says it, the course does not say it either.
- **A chat is not a source**, and neither is the note a course is made from: they are what gets checked. Nor is a
  page only one person can open. Prefer textbooks, university pages, standards and the maker's own documents.
- **One claim, one fact**, in your own words, exact enough for someone else to hold it against the page. Do not
  make a claim say more than its page does.
- **List what a picture, a wrong option or a hint asserts too**, when it states something about the subject.
- **`asOf`** for anything that goes out of date: sizes, speeds, records, who makes what. Put the date in the
  screen's own words as well ("a typical workstation in 2020"). Wording such as "newest" or "today" is refused on a
  screen with no dated fact; a plain date is better anyway.
- **Numbers you made up** for a sum ("a program needs 40 minutes") are not facts. Write them so that nobody could
  take them for one, and never give an invented number to a real product.
- **Sources stay out of the lesson.** Never "the page says" or "no date is given": he sees them under Sources.
- Every screen is named by at least one fact: the one it states, or the one its question rests on.
- **The lesson rules are different.** At most 5 screens. Quiz screens may be most of a lesson, and no typed step is
  needed, but the last screen is something to work out. Use a step where there is an honest sum, and more than one kind of
  sum in a course: reading a value off a picture, a comparison, two steps in a row, not one multiplication each time. There are no
  typed words: spelling and synonyms would mark right answers wrong. As in section 13, start with a recap.
- `sources` in `course.json` is still needed; one line that names the main source and points to `facts.json` is enough.
- The validator checks the list against the lessons, the dates, and that no source is a chat or a private address.
  It cannot tell whether a page really says what the claim says. For a course the app builds, a second session does
  that before it is published (ai-sessions.md section 11); one written by hand needs a second reader too.

## 15. Parts that arrive with later stages

Added to this file when they exist (ROADMAP.md): prerequisite levels between map nodes (E1).
