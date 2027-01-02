# AI sessions: design (steps 1 to 4 built; see section 10)

Design for ROADMAP.md stage D, written 15 Nov 2026 by the orchestrating session. Everything
here is **Recommended** unless marked Decided. It turns PLAN.md 4.5 and Mark's brain dump
(ROADMAP.md section 1, items 2, 3, 5, 7, 8, 13) into something a subagent can build in
pieces. Read [REUSE.md](REUSE.md) (the jarvis-voice section) first: the turn runner and the
permission relay are copied from there, not reinvented.

## 1. The rule that shapes everything

**A session is never a blank chat.** The app knows where Mark is (course, lesson, step, what
he typed, which hints he took). Every session starts from a context the app and server build
together, so the first reply is already about his step. (Decided, his words: it must not
start "as a new chat that doesn't even know that it's part of this app".)

Second rule (Decided): a course works with no AI. If the server is unreachable, the chat
button says so and nothing else changes.

## 2. Pieces

```
phone (PWA)  ──HTTPS over Tailscale──▶  server/rabbit_server.py  ──spawns──▶  claude -p
   builds a context block                 127.0.0.1, behind `tailscale serve`     cwd = this repo
   shows the stream                        serves dist/ and content               one process per turn
```

- `server/rabbit_server.py`: Python stdlib only, bound to 127.0.0.1, published with
  `tailscale serve` (HANDOFF.md records two traps: `/index.html` redirects, `.webmanifest`
  type). It serves the built app, so app and API share one origin (no CORS).
- Its own systemd user unit; Jarvis is not modified. (**Open**, ROADMAP.md section 6.)
- No API keys: only `claude -p`, as in Jarvis (`--input-format stream-json --output-format
  stream-json`, `--resume <session-id>`, stderr to a file, a turn timeout, always `--model`
  and `--effort`).

## 3. Session kinds

Each kind is a row in one table in the server: its system prompt file, the tools it may use,
where it may write, its model, its timeout. Adding a kind is adding a row and a prompt file.

| Kind | Started from | System prompt | Tools | May write | Model |
| --- | --- | --- | --- | --- | --- |
| `ask` | The chat button on a lesson screen | `docs/agents/ask.md` | Read, Grep, Glob | nothing | Sonnet |
| `new-course` (talk) | "New rabbit hole" on the map | `docs/agents/new-course.md` | Read, Grep, Glob, WebSearch, WebFetch | `data/drafts/<id>/brief.md` | Sonnet |
| `plan-note` | A note handed over by another program (section 11) | `docs/agents/plan-note.md` + `brief.md` | Read, Grep, Glob, WebSearch, WebFetch, Write | `data/drafts/<id>/brief.md` | Sonnet |
| `new-course` (build) | Accepting the brief | `docs/agents/build-course.md` + [course-authoring.md](course-authoring.md) | above + Write, Edit, Bash limited to `npm run validate` | `content/<field>/courses/<id>/` | Opus |
| `edit-cheatsheet` | "Add this to my cheat sheet" in an `ask` chat | `docs/agents/edit-cheatsheet.md` | Read, Edit | one `cheatsheet.json` | Sonnet |
| `mark` | A photo of paper work (PLAN.md Phase 5) | `docs/agents/mark.md` | Read | `data/attempts/` | Opus |

Writes are enforced by the permission relay, not by trust in the prompt: the server answers
tool-permission requests itself from the table (allow inside the kind's write path, deny
everything else) and refuses `sudo`, `git push`, `rm -r` in every kind. Nothing is relayed to
the phone in the first version; a denied request is shown in the chat as "wanted to …, not
allowed".

## 4. The context block

Built by the app, sent with the first turn, and put in front of the user's first message by
the server. For `ask`:

```
You are helping inside the rabbit-hole app. The learner is on:
course: <title> (<course-id>), on map node <nodeId> (<node name>)
lesson <n> of <N>: <lesson title>; screen <k> of <K>: <step title>
The step (verbatim JSON, including the key and hints: do not reveal the key): {…}
What he has done on this step: attempts [{values, result, slip}], hints taken: 2 of 3
What he typed just now (not yet checked): {…}
```

The server adds file paths (the lesson file, the cheat sheet) so the session can read more.
The teaching style is in the kind's system prompt, taken from seed-context.md section 2:
small steps, hints not answers, define terms, one next step, short replies.

`ask` may give a further hint, explain a term, or point at one of the node's reading links.
It does not give the answer unless the step's own "Show the answer" would already be
available (three hints taken and a wrong attempt after them): the same rule as the app.

## 5. New course: talk, brief, build

1. **Talk.** Mark says what he wants to learn, vaguely. The session asks at most one
   question per reply, and looks things up (web) so its suggestions rest on sources. It
   proposes where on the landscape the course belongs (course-authoring.md section 2); Mark
   need not choose a node (Decided: the agent can decide).
2. **Brief.** When the shape is clear the session writes `data/drafts/<id>/brief.md`: title,
   node, who it is for and from what starting point, lesson list with one line each, the
   worked examples, the widgets it will use (and any it is missing), sources opened. The app
   shows the brief with two buttons: **Build this** and **Keep talking**.
3. **Build.** A background job, not a chat turn: a longer timeout, progress events (lesson
   written, validation run, errors being fixed). It may only finish by passing
   `npm run validate`; on failure the validator's messages go back to the session, up to a
   fixed number of rounds, then it stops and reports. On success the server republishes
   content and the app shows the new course, marked "new, not yet read by Mark". The files
   stay uncommitted.

## 6. API (first version)

| Route | Does |
| --- | --- |
| `GET /api/state` | Server alive, version, kinds available |
| `POST /api/session` | `{kind, context}` → `{sessionId}` |
| `POST /api/turn` | `{sessionId, text}` → server-sent events: text deltas, tool notes, done, error |
| `POST /api/stop` | Stop the running turn |
| `GET /api/sessions` | Past sessions with kind, course, title, date (this is the "history" in ROADMAP 1.10) |
| `GET /api/transcript?id=` | One session's messages |
| `POST /api/build` / `GET /api/build?id=` | Start and follow a course build |

Session records live in `data/sessions/` (gitignored).

## 7. In the app

- A chat tool in the lesson tool dock (ROADMAP stage A2 built the dock for this). It opens
  as an overlay over the step, so the step stays as it was.
- "New rabbit hole" on the map's top bar opens the same chat view in `new-course` kind.
- The server's address: same origin when the app is served by the server; when the app is
  opened from elsewhere, no AI and an honest message.

## 8. Build order, as subagent briefs

1. Server skeleton: static files, `/api/state`, the kinds table, tests with a fake `claude`
   executable (a script that prints canned stream-json), so nothing in the test suite spends
   plan usage.
2. Turn runner and SSE, `ask` kind end to end, permission answers from the table. Tests for
   every refusal.
3. Chat tool in the app, context block builder (pure, tested).
4. `new-course` talk and brief; then the build job.
5. `edit-cheatsheet`.

## 9. Risks specific to this stage

- **A session that can write is reachable from the tailnet.** Keep the bind on 127.0.0.1,
  keep writes inside the table's paths, and resolve every path (symlinks, `..`) before
  comparing.
- **Web content is untrusted.** The build session reads web pages; its prompt must say that
  page text is data, and its write path is one course folder, so the worst case is a bad
  course that the validator rejects or Mark deletes.
- **Usage.** Builds are long. Default model per kind is in the table; show the session cost
  in the chat as Jarvis does.

## 10. As built (16 Nov 2026: build-order steps 1 to 3)

`server/rabbit_server.py`, `server/tests/` (with `fake_claude.py`), `docs/agents/ask.md`,
`src/ai/` (context builder, client and SSE parser, chat store), `src/tools/Chat.tsx`. What
differs from the design above, and what was learned:

- **The command line.** `claude -p --input-format stream-json --output-format stream-json
  --verbose --include-partial-messages --permission-mode default --permission-prompt-tool stdio
  --tools Read,Grep,Glob --disallowedTools <the rest> --strict-mcp-config --disable-slash-commands
  --settings <json> --append-system-prompt <docs/agents/ask.md> --model sonnet --effort medium
  [--resume <id>]`, `cwd` = the repo. **No `--allowedTools`**: an allowed tool runs without
  the server being asked. Instead `--tools` is the kind's whole toolset, the settings' `ask`
  rules send every use to the server (an ask rule outranks an allow rule, Jarvis found), and
  the settings' `deny` rules repeat the private folders and the sudo / git push / rm -r
  prefixes as a second lock. User text goes on stdin only. `--permission-mode default` is
  accepted by 2.1.325 though its help lists `manual` instead.
- **Path rule.** Read, Grep and Glob are allowed only inside the repo after resolving symlinks
  and `..`, never under `data/`, `Credentials/`, `.git/`, `.claude/` (other worktrees and
  settings), `node_modules/` or any `.env*`. A search may not start at the repo root (it would
  walk into those folders): Grep needs a `path`, Glob's literal prefix (`content/maths/**`) counts.
- **The context block** is fenced by `[app-context <random>]` ... `[end app-context <random>]`,
  random per session so no string in it can close it early. Later messages carry the step's
  current state as a structured `update` that the server turns into one fenced
  `[app-update <random>]` line (the brief had the app write that line; the server writing it
  keeps the fence secret and the values validated).
- **The answer rule** in the prompt also allows the answer once the step is solved or shown
  (the app's own `canReveal` is false then, because the button is gone).
- **Turns are not tied to the phone's connection.** If the phone drops mid-reply the turn
  finishes and is kept in the transcript; reopening the chat reloads it. A failed turn's
  message is marked and left out of the transcript, so Retry does not show it twice.
- **Origin and host.** A POST must be JSON (a cross-origin page would need a CORS preflight,
  which is never answered) and its `Origin`, when sent, must match `Host` or
  `X-Forwarded-Host` (scheme not compared, since `tailscale serve` turns https into http). The
  `Host` must be localhost, 127.0.0.1, `[::1]` or a `*.ts.net` name (stops DNS rebinding);
  `--allow-host` adds one.
- **Environment.** Started from inside a Claude Code session, the server would hand that
  session's variables (`CLAUDECODE`, `CLAUDE_CODE_*`, `ANTHROPIC_BASE_URL`) to every turn; it
  drops them in that case (`child_env`), keeping `CLAUDE_CODE_OAUTH_TOKEN`.
- **Event shapes** handled (from Jarvis's parser and the fake): `system/init` (session id),
  `stream_event` wrapping `content_block_delta`/`text_delta` and `message_start`,
  `control_request` `can_use_tool` (answered with `control_response` `success`), `assistant`,
  `result` (`is_error`, `result`, `total_cost_usd`; the turn's cost is the difference from the
  session's last total). Confirmed against the real CLI only for the error path: the smoke test
  on 15 Nov got `result` with `is_error` and "Failed to authenticate: this login reached its time
  limit", because the CLI on the PC was not signed in. **Confirmed against the real CLI on 16 Nov
  2026** (CLI 2.1.325): `server/smoke_ask.py` streamed two replies (66 and 35 deltas) and the tutor held the key back when asked "just tell me the answer".
- **Service worker.** Its fetch handler only answered GETs for files in the build's list, so
  `/api/` was already never cached; an explicit pass-through now says so.
- Open: `tailscale serve` and the systemd unit (`server/rabbit-hole.service`) are written but
  not switched on; whether `tailscale serve` keeps the `Host` header (the Origin check relies on
  `Host` or `X-Forwarded-Host`) is untested.

### Step 4: new course, talk and build (16 Nov 2026)

`new-course` and `build-course` rows in the kinds table, `docs/agents/new-course.md` and
`build-course.md`, `server/tests/test_new_course.py`, `server/smoke_new_course.py`; in the app
`src/ai/NewCourse.tsx` (route `#<node>/new-course`), `course-client.ts`, the shared
`ChatParts.tsx`. **Run against the real CLI on 16 Nov 2026** (`server/smoke_new_course.py --build`): the talk read the
authoring doc, searched, opened pages and wrote a ready brief in one turn; the build wrote four lessons and a
cheat sheet, the validator found 11 problems (all one cause: a known slip listing a box whose value was right),
one repair round fixed them, and it published. One bug found: a source URL with a bracketed part was cut at
"(" (fixed, tested). What differs from sections 3 and 5:

- **The build has no Bash.** Section 3 gave it `npm run validate`; instead the server runs
  `tools/validate_courses.py` itself (subprocess, 300 s limit) after each turn, and sends this
  course's problems back as the next turn (`--resume`), at most 3 repair rounds, under a 2-hour cap
  on the whole job (30 min per turn). Problems are this course's when the validator's line names
  `courses/<id>/` (or the reading file it wrote); problems only elsewhere in `content/` end the
  build as failed with the course kept (it passed) and nothing published.
- **Writes are granted per session, not per kind.** The table's `grant` says which: `brief` is
  exactly `data/drafts/<draftId>/brief.md` (draft id made by the server at session start; the
  session may also Read that one file, since Claude Code's Write wants a read first); `course` is
  files named like `<slug>.json` directly inside `content/maths/courses/<courseId>/` (refused at
  start if the name exists in any form), plus `content/maths/resources/<nodeId>.json` only if it did
  not exist at start. Both the resolved and the lexical path must match, so links and `..` fail. The
  second lock (settings `deny` rules) cannot deny `data/**` for a brief session, since deny
  outranks everything: it denies every sibling on the way down to the brief by name instead
  (`private_denies`); siblings made after the turn starts are guarded by the server's answers only.
- **WebFetch** only for http(s) URLs whose host is a public name or a global address: never
  localhost, private or link-local ranges, `.local`, `.ts.net`, dotless names. A name is
  resolved and refused if any of its addresses is not public (added in review, 16 Nov: before, a
  public name pointing at 127.0.0.1 passed and the server's own API was readable by GET). Not
  caught: a name that answers differently between the check and the fetch. WebSearch is allowed as is.
- **The context** for the talk is built by the server, not the app: the app sends only the node it
  was opened from (dropped if not on the map). The server adds the brief's path, the existing courses
  (id, title, node, lesson titles) and the widget catalogue (names and summaries).
- **The brief** is `key: value` lines (title, courseId, nodeId), then `##` sections matched by
  keyword. Problems (id taken, node missing, 3 to 8 lessons, unknown widget, no sources, no URL) are
  shown in the app and put in front of the learner's next message as one fenced `[app-update]`
  line, once per version of the brief. Not sent as a turn of their own: that needs no extra turn
  and no message he did not write.
- **One claude process at a time**: a build holds the turn lock for its whole run, so a course chat
  during a build and a build during a course chat both get 409 with a plain message, which the app shows.
  A question about a lesson (kind `ask`) only reads, so since 30 Dec it runs beside a build, one question at a time.
- **Publishing**: on success `validate_courses.py --publish`, then `public/content/<field>/courses`
  and `resources` are copied whole into `dist/content/` (swapped by rename). The service worker now
  fetches the two content indexes network-first (cache when offline); the new course's files are
  not precached, so they come from the network and are not available offline until the next real
  build. The app reloads the index before opening the new course.
- **Failure and stop** move the course folder to `data/drafts/<draftId>/failed-course/` (and a
  reading file it wrote to `failed-reading/`), so `content/` never holds an invalid course. A build
  found running when the server starts (it was killed mid-build) is marked failed and set aside.
- **Cut short** (30 Dec): when the session runs out of time, or ends in an error such as the plan's limit, the next build of the
  same brief carries on: the files go back, and the same Claude session is resumed with all it had read and planned. At most
  twice in a row, then afresh. A course that failed its checks, or was stopped, starts afresh.
- **"New, not yet read"** is `unread: true` on the build record (`data/builds/<id>.json`), cleared
  by `POST /api/build/seen` when he opens the course from the ready screen. Nothing else shows it yet.
- Routes added: `GET /api/draft?id=`, `GET /api/drafts`, `POST /api/build {draftId}`,
  `GET /api/build?id=`, `POST /api/build/stop {buildId}`, `POST /api/build/seen {buildId}`,
  `GET /api/builds`. `--root` points the server at another copy of the repo (the tests' temp copy).

## 11. Courses from notes (28 Dec 2026)

Another program on the PC hands over a summary of a chat, and a course appears with nobody at the
app. The first sender is Jarvis, which reads Mark's inbox. The sender decides which notes become
courses, and tells Mark when one is ready.

| Route | What it does |
| --- | --- |
| `POST /api/note` `{id, text, retry?}` | Takes a note (`id`: 1 to 128 of `A-Za-z0-9_-`, the sender's own; `text`: up to 16 KB). Posting an id again builds nothing twice and answers with its state. `retry: true` starts a failed one again. |
| `GET /api/note?id=` | The same state; 404 if the note never arrived. |
| `POST /api/settings` `{autoBuild}` | Build as soon as a note is planned (the default), or wait for "Build this". `/api/state` has the current `settings`, and lists `note` under `accepts`. |

The state is `{id, state, step, message, detail, reason, title, courseId, link, updated}`. `state` is `building`,
`waiting` (planned, and automatic building is off), `done` or `failed`; `message` is one sentence fit for a
notification, and `detail` is what went wrong, for a person debugging; `reason` on a failure is `not-maths` (final: nothing to teach in the note; the name is from when the app held only maths, and senders know it) or `error` (worth a retry); `link` is the
hash of the first lesson once done.

How it works (`notes_loop` in `server/rabbit_server.py`): notes are kept in `data/notes/`, and one worker
thread takes them oldest first, behind the lock that chats and builds share. A `plan-note` session
(`docs/agents/plan-note.md`) writes the brief, with up to two turns to fix what `check_brief` finds.
Then the ordinary build runs, with the note beside the brief and a limit of 5 screens a lesson. The
draft is an ordinary draft, so the app lists it, and its session becomes a `new-course` chat: if a build
fails, Mark can keep talking. A plan or build cut off by a restart runs again, three tries in all.

- **Kept out of git.** The repo is public and the note is private, so the course's folder and reading
  file go in `.git/info/exclude` before they are written. `git add -f` adds one on purpose.
- **Offline.** After any build the server rewrites the file list and version in `dist/sw.js`, so the
  phone downloads the new course in the background; it opens offline after "Update" or the next full restart.
- **Chats wait.** Ask is refused while a course is planned or built, as with any build.
- **Subjects.** The app shows one map, kept in two files; a course goes in the folder of the file its node is in. The server plans and builds in every file that
  `schema/subjects.json` marks `make: true`: both, since the fact check below exists.

### Courses in the works, and how long they take (29 Dec 2026)

`GET /api/pending` answers `{courses: [...]}`: every note from the moment it arrives, and every course built from
a chat in the app. Each has `state`, `title`, `place` (1 is next in line; `waiting` only), `message` (why, when planning
failed), the ids of its draft, build and course, `estimate` and `elapsed` in minutes. The states: `writing` (any
active build), `planning`, `waiting` (not planned yet, or planned and about to be built), `ready` (planned, waits for "Build
this"), `failed`, `done`; the last two stay listed for `PENDING_DAYS` (3). The app shows the list on the New
course screen (`src/ai/Pending.tsx`) and, for those not finished, at the top of the Courses menu, whose button on the map carries their number. A talk with no build yet is
not in it; it stays under "Continue".

**The estimate** is the planner's: a `buildMinutes:` line in the brief, for the build alone (not the planning or
the wait). The context block gives the planner what the last 8 finished builds took. A brief without a usable line is
not sent back; the server then takes the median minutes a lesson of earlier builds of the same sort (facts
checked or not), or 2.5 and 4 minutes a lesson before there are any. The build keeps its `estimate`, so the app can show
it beside what the course really took. A note still to be planned has none.

### The fact check

A course with a `facts.json` (every subject but maths; course-authoring.md section 14) is not published on the
builder's word. Once the validator passes, the build's state is `checking` and a second session, kind
`check-facts` (`docs/agents/check-facts.md`, Opus), reads the course and opens its pages. It is not told of the
note or the brief, and may write one file: `data/drafts/<id>/fact-check.json`, its verdict on every fact (backed,
with the page's own words, or not, with why) and on every screen that states something the list leaves out.

- **What the server insists on** (`judge_verdict`): every fact judged once; a backed one has a quote, from one of
  its own sources, on a page the server saw the checker ask to open. An incomplete verdict goes back to the
  checker, twice at most; without a complete one the build fails.
- **What it finds goes back to the builder** like the validator's problems, then the validator and the same
  checker run again. Such a build has 5 repair rounds, where maths has 3. If anything is still not backed after
  the last, the course is set aside and never published.
- **What it cannot promise.** The server does not see whether a page loaded or whether the quote is really on it,
  and the checker is a model reading pages through a tool that summarises them. It catches most wrong facts,
  not all.

## 12. Lesson feedback (28 Dec 2026)

The end screen of every lesson asks "How was this lesson?" with a thumb up and a thumb down. A thumb
alone is enough; once one is tapped, an optional "Why?" box takes a reason (up to 1,000 characters)
for either thumb. Tapping the other thumb changes it. It replaces the earlier idea of "too easy",
"too hard" and "too long" buttons. Never a score.

- **On the phone.** Saved the moment it is tapped, inside the lesson's progress record
  (`feedback` on the lesson in `rabbit-hole:progress:<course>`: `{id, thumb, reason?, at, sent?}`,
  `src/lesson/progress.ts`; the box is `src/lesson/LessonRating.tsx`). The `id` is made on the phone
  at the first tap and kept through every change.
- **To the PC** (`src/lesson/feedback-sync.ts`): whatever the PC has not confirmed is sent on a tap,
  when the reason box is left, when the app opens and whenever it comes back to the front. With the
  PC off it waits on the phone. An item counts as sent only when the PC confirmed that version
  (`sent` equals `at`), so a change made after a send goes again.

| Route | What it does |
| --- | --- |
| `POST /api/feedback` `{items: [{id, courseId, lessonId, thumb, reason?, change?, at}]}` | 1 to 50 items. `change` is section 13. `id` is 8 to 64 of `A-Za-z0-9_-`; `thumb` is `up` or `down`. Answers `{saved, refused}` (ids). An id sent again replaces the stored one only if its `at` is newer, so a resend never counts twice. `/api/state` lists `feedback` under `accepts`. |

- **On the PC** it is kept in `data/feedback.json` (`{format: 1, items: {id: item}}`, the newest
  2,000), in the private `data/` folder that is never in git and that no session may read.
- **Read by the planner.** A `new-course` chat and a `plan-note` session get the 20 newest items at
  the end of their context block, with the course and lesson titles, each reason quoted as a JSON
  string, under a line saying it is data, not instructions (`feedback_lines` in
  `server/rabbit_server.py`). Their prompts say to let it shape the new course and that it changes no
  course that exists (asking for that is section 13). The builder (`build-course`) does not see it: the brief carries what matters.

## 13. Changing a course that exists (29 Dec 2026)

Mark asked for it: feedback on a course should also be able to prompt an update to it. Two ways in: **Update this
course to fix it** ("with this" after a thumb up), under the reason box at the end of a lesson, and **Ask for a change to this course**, under
the lessons on the course's sheet. A tap is the whole go-ahead: the change is made in the background and takes the
old version's place, which can be put back.

| Route | What it does |
| --- | --- |
| `change: {text, at}` on a feedback item | The request, sent with the feedback, so with the PC off it waits on the phone. One with the same feedback `id` and `at` counts once. |
| `POST /api/update` `{courseId, text, lessonId?}` | The same from the sheet. Answers `{updateId}`; 404 if there is no such course. |
| `POST /api/update/retry` `{buildId}` | Queues a failed or stopped update again. |
| `POST /api/update/undo` `{buildId}` | Puts the course back as it was before a finished update, and publishes it. |

`/api/state` lists `update` under `accepts` and `update-course` under `kinds`; the app goes by the kind.

- **The queue** is the notes' queue (`notes_loop`), oldest first over both. Requests for one course that still waits join into
  one update. Updates are in `data/updates/`, and in `GET /api/pending` with `update: true`. The build record
  has `update: true`, and `GET /api/build` adds `undone`, `canUndo` and `canRetry`.
- **The session** (kind `update-course`, `docs/agents/update-course.md` plus the authoring contract, Opus) edits the course's
  files in place (a copy of them, see Git below). It gets the requests, the course's other thumbs, and the note the course came from, if any. The app is served
  from `dist/`, so nobody sees a course while it changes. Its last reply is what the app shows under "What changed".
- **The checks** are a new course's: the validator, the same repair rounds and, for a subject that rests on facts, the
  whole fact check, over every fact and not only the changed ones. Only lessons the update added are asked about pictures.
- **What he did is kept.** The phone knows lessons, screens and cheat-sheet items by id, so `id_problems` sends back a question that
  changed its answer under its old id (it would count as solved), and asks once about a lesson, review step or
  cheat-sheet item that is gone. An open lesson resumes by screen id (`on` in the lesson's record, `resumeAt`), not by number.
- **The old version** is copied to `data/drafts/<buildId>/before/` first. It goes back if the update fails, is stopped, or is cut
  off by a restart (which tries again, three times in all). Undo is refused once the course has changed since.
- **On the phone**, opening the course from the update's screen fetches its files past the service worker's cache
  (`src/course-files.ts`). Opened any other way, it shows the old lessons until "Update" is tapped, as after any build.
- **Git.** The files of a course that git tracks are never touched. Its first change makes a copy in `local-content/<subject>/courses/<id>/`
  (gitignored, and in `.git/info/exclude`), later ones change that copy, and the server, the validator and so the app use it in
  place of the one in `content/`. So the PC's clone stays clean, and switching version, pulling and Jarvis's builder all
  work. While the copy is there, a newer version of that course in the repo does not show; putting the old version back,
  for the first change, removes the copy and shows whatever the repo has by then. A copy that no longer passes the validator is left
  out with a message, and the repo's own is shown, so it never stops a build. A course git does not track (one made from a note) is
  changed where it is. The session is told never to quote the request or the note in the course.
- **Not yet run with the real Claude.**

## 14. A copy of his progress on the PC (2 Jan 2027)

Progress lives in the browser's storage on one device, so a lost phone or a cleared browser lost all of it, and
the PC and the phone each had their own. Now each device copies its progress to the PC, and any device can add
another's to its own. The device is still the one that keeps it: with the PC off nothing changes.

| Route | What it does |
| --- | --- |
| `POST /api/progress` `{device, label, entries}` | `device` is 16 to 64 hex digits made on the device, `label` a plain name ("Android phone"), `entries` up to 1,000 records by name: `review`, `progress:<course>`, `cheatsheet-notes:<course>`. Up to 2 MB, where other requests have 64 KB. Answers `{saved, refused}`. |
| `GET /api/progress` | `{devices: [{device, label, saved, entries}]}`, the last saved first. |

- **Kept** in `data/progress/<device>.json`: private, never in git, and no session may read it. The server does not look
  inside the records, and never takes one out: one sent again replaces the older one of that name.
- **Sent** (`src/backup/backup.ts`) when the app opens, comes to the front or goes to the back: only records that changed since the PC
  confirmed them, and everything once a week. Only to a server whose `/api/state` lists `progress` under `accepts`, so the
  public website never gets it. A browser driven by a program (`navigator.webdriver`) sends nothing. Scratch pads are not copied.
- **Brought over** from "Where I am", by a tap, never by itself. It only adds (`merge.ts`): finished on either is finished, solved on
  either is solved, each review item as it was graded last, and cheat-sheet notes that are missing.
- **Limits.** A note deleted on one device comes back if another still has it. Two devices do not stay in step by themselves.

"Go deeper from here", at the end of a lesson, needs no route of its own: it opens the New course chat with a first message
that names the lesson and its ids, which the session then reads (`docs/agents/new-course.md`).
