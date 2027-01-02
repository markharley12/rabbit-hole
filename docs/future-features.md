# Future features

Written 2 Jan 2027, when Mark asked for self-directed development: think about what the app is for, and write
down what could make it better at that. Nothing here is decided unless it says so. [ROADMAP.md](ROADMAP.md)
has the stages already planned; this is the list to choose the next ones from.

## What the app is for

Seeing a whole field as one map, going down any hole in it as deep as he wants, and **still knowing it
afterwards**. That is three jobs, and a feature is worth building if it makes one of them better:

1. **Find the way**: where am I, what is under this, what do I need first?
2. **Learn it**: work it out himself, with a picture, in five spare minutes.
3. **Keep it**: have it in a month, and find it again when it is needed.

The weakest today is the third. Courses are made faster than they are remembered: review asks the same question with the same
numbers, and once a course is done there was no way back to one thing in it. The next weakest is the first, going *down*:
courses know their neighbours only through a few hand-written tunnels.

## Built with this note (2 Jan 2027)

- **Continue** on the home screen. Job 1.
- **Go deeper from here** at the end of a lesson: one level down, the groundwork, or what it leads to. Jobs 1 and 2.
- **Search the lessons he has done**, and reread a screen in place. Job 3, and a first piece of the book below.
- **A copy of his progress on the PC**, and adding one device's to another. Job 3: nothing is kept if it can be lost.

## Next, in the order I would build them

### 1. Review that asks for the method, not the answer
A review step has the same numbers each time, so he can remember "16/5" instead of how to get it. Let a step say how its
numbers may vary (small ranges, conditions that keep the answers clean); the validator already derives every key from `verify`, so it can
check a set of variants ahead of time and publish those, with no sympy on the phone. Maths first; outside maths, two or three
wordings of a question written by the builder.
*Size:* large (format, validator, authoring rules, courses updated one by one). *Open question 3 in the roadmap.* **Needs Mark:** nothing to start.

### 2. The descent: what is under what
Show the courses as a shaft, not a list: from "How a CPU runs a program" down through pipelining, branch prediction, the predictor's
tables, the transistor. `tunnels` already holds `needs`; add a `deeper` kind and draw the chain on the course's sheet, with an empty
place at the bottom that opens "Go deeper". Also let a tunnel join maths to the other subjects, which the validator refuses today
because they are kept in two folders ("Gradient descent" and how a language model learns belong together).
*Size:* medium. Cross-subject tunnels alone are small, and a good first step.

### 3. The book (Mark's idea, 29 Dec 2026)
Once some courses are finished, a book of everything gone through: pages to refer back to and search. Search over finished lessons is
the first piece. **Open, and Mark's to settle:** is the book written first and the courses made from it, or do both come
from one structure?

- *Gathered from the courses:* each course's ideas, pictures, cheat sheet and sources, set as a page per section of the map. Nothing new is
  written, so nothing new can be wrong, and it exists at once for every course. It reads like notes.
- *Written first:* a chapter with its facts and pages, then lessons made from it. It reads better and checks facts once, but every
  course so far has no chapter, and a build takes longer.

Recommended: gather first, see whether he opens it, then decide about writing.

### 4. Find the gap before the course
Three or four questions from across a course before it starts: what he gets right he can skip, and what he misses tells him what to
watch for. The questions exist already (the `review` ones). He asked to be tested to find real gaps, and trying before
being taught may help even when the answer is wrong; **open a source for that** before relying on it (docs/learning-science.md).
*Size:* medium. It must never read as a score.

### 5. Explain it back
At the end of a lesson, one box: "say in your own words why this works", and the tutor says what is missing. Saved to his notes, so it is
in the book too. Needs the PC; without it the box is still a note.
*Size:* small to medium. Costs a little of the plan on each use.

## Good, later

- **Photo marking** (Phase 5 in PLAN.md): a photo of his page, marked. The biggest thing in the first plan not built, and he works on paper. Needs him to
  try it on real pages.
- **Tap a term** to see what it means and where he first met it: the `define` entries of all courses are already a glossary.
- **Widgets that answer**: a question answered by setting the picture right ("turn the vector until it stops turning"). Today a picture is
  explored, and tapped only in a `choice`.
- **A map of what he knows**: circles shaded by what was done and is still being recalled, fading as reviews lapse. Shows decay, never a mark out of 100, and blank stays blank.
- **Review gaps from his own history**, in place of one ladder for everybody. Needs a few months of reviews; the copy on the PC is where they would come from.
- **Listen to a course** on a walk: text screens read aloud by the phone. No sound files needed.
- **A nudge when reviews are due.** Only if he asks: a phone that nags is easy to start ignoring.
- **The other subjects as deep as maths** (Mark, 31 Dec: over time). One more level under their sections, a subject at a time, beginning where he goes: computing.
- **Devices that stay in step by themselves.** The merge is built and only ever adds, so this is a small change once the button has been used for a while.
- **A course for two**: send a course pack to somebody and have it open from a link.

## For the courses themselves

- **A review of a course by someone who tries to learn from it**: a session that gets only the screens, answers as he would, and reports
  where a question could be answered without the lesson, or not even with it. Today courses are checked for being right, not for teaching.
- **What the thumbs say together**: a monthly look at all feedback, attempts and hints for screens where he stuck. His attempts are in the
  copy on the PC, which no session may read: **needs Mark's yes.**
- **More library pieces**, from what builders report as missing: a timeline to drag through, a map with places, a circuit that runs, a vector to turn by hand.

## Not worth it

Streaks, points, levels and leaderboards (they reward opening the app, and he wants no scores). Courses for every empty circle
(a map full of courses nobody chose is harder to use than an honest one with gaps).
