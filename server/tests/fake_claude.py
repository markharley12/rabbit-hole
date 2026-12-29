#!/usr/bin/env python3
"""A stand-in for `claude -p` in stream-json mode, so no test spends plan usage.

The event shapes are the real CLI's (Claude Code 2.1.325, checked against the
smoke test of 15 Nov 2026 and jarvis-voice's parser): a `control_request`
initialize from the host, a `system` init with the session id, `stream_event`
wrappers around the API's streaming events, `control_request` can_use_tool
questions that wait for a `control_response` on stdin, an `assistant`
message, and a `result`.

FAKE_CLAUDE_MODE chooses the script:
  normal   text, three permission questions (an allowed Read, a Write, a Read
           under data/), the answers echoed back as text, a result
  slow     one delta, then hangs (for stop, timeout and the 409)
  error    a result with is_error
  crash    a line on stderr and exit 3 with no result

For new-course (the talk), the brief's path is read from the context block:
  brief        writes a valid brief (courseId $FAKE_BRIEF_COURSE, default
               tiny-course) to the path it was given
  brief-taken  writes a brief whose courseId is taken and whose node is missing
  brief-escape asks to write everywhere it must not, then reports the answers

For build-course, the folder is read from the first message; the files come
from fixtures/tiny-course with the id and node put in:
  build          writes the valid tiny course
  build-fix      writes it with a wrong key, then fixes it on the repair turn
  build-invalid  writes it with a wrong key every time
  build-escape   asks to write outside its folder (and a subfolder, a non-JSON
                 file, an existing course), then writes the valid course
  build-slow     writes course.json, then hangs (for stop)

For a note (plan-note, then build-course), one mode that plays both parts:
  note            the brief as in `brief`, then the course as in `build`
  note-bad-brief  a taken courseId first, fixed when the app says so
  note-bad-build  the brief, then a build that never passes
  note-long       the brief, then a first lesson of 6 screens, cut on repair
  note-no-pictures  the brief, then a lesson with no picture, drawn on repair
  note-never-pictures  the same, but it never draws one
  note-no-course  writes nothing and says NOT A COURSE
  facts           a brief on the everything-else map, a course with facts.json,
                  then (check-facts) a verdict that backs every fact
  facts-wrong     the same, but the first verdict finds two problems
  facts-never     every verdict finds a problem
  facts-lazy      the first verdict backs a page it never opened
  facts-silent    the checker never writes a verdict
  facts-escape    the checker asks to change the course, then backs every fact
  facts-slow      the checker hangs (for stop)

For an update (update-course), on a course made of the fixture; the repair turn always writes the good version:
  update          a new hint in the first lesson and a second lesson
  update-swap     first asks another question under the old screen's id
  update-drop     drops the old lesson for a new one, and keeps to it when asked
  update-invalid  a wrong key every time
  update-nothing  changes no file and says why
  update-slow     writes course.json, then hangs (for stop)

An allowed Write or Edit is carried out by this script, as the real tool would.
FAKE_CLAUDE_LOG, if set, is a file this appends one JSON line to per run:
{argv, stdin: [every message it read]}.
"""

import json
import os
import re
import sys
import time
import uuid

MODE = os.environ.get("FAKE_CLAUDE_MODE", "normal")
LOG = os.environ.get("FAKE_CLAUDE_LOG")
FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "tiny-course")
seen = []


def out(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def read():
    line = sys.stdin.readline()
    if not line:
        return None
    msg = json.loads(line)
    seen.append(msg)
    return msg


def save_log():
    if LOG:
        with open(LOG, "a") as fh:
            fh.write(json.dumps({"argv": sys.argv[1:], "stdin": seen}) + "\n")


def delta(text):
    out({"type": "stream_event", "event": {"type": "content_block_delta", "index": 0,
                                           "delta": {"type": "text_delta", "text": text}},
         "session_id": SESSION, "parent_tool_use_id": None, "uuid": str(uuid.uuid4())})


def ask(request_id, tool, inp):
    out({"type": "control_request", "request_id": request_id,
         "request": {"subtype": "can_use_tool", "tool_name": tool, "input": inp,
                     "tool_use_id": "toolu_" + request_id}})
    while True:
        msg = read()
        if msg is None:
            return "eof"
        if msg.get("type") == "control_response" and (msg.get("response") or {}).get("request_id") == request_id:
            return (msg["response"].get("response") or {}).get("behavior", "?")


argv = sys.argv[1:]
SESSION = argv[argv.index("--resume") + 1] if "--resume" in argv else str(uuid.uuid4())

# The host's initialize request, then the user message.
user = None
while user is None:
    msg = read()
    if msg is None:
        save_log()
        sys.exit(1)
    if msg.get("type") == "control_request":
        out({"type": "control_response", "response": {"subtype": "success", "request_id": msg.get("request_id"),
                                                      "response": {}}})
    elif msg.get("type") == "user":
        user = msg

if MODE == "crash":
    save_log()
    sys.stderr.write("boom: fake crash\n")
    sys.exit(3)

out({"type": "system", "subtype": "init", "session_id": SESSION, "model": "claude-sonnet-fake",
     "tools": ["Read", "Grep", "Glob"], "cwd": os.getcwd(), "permissionMode": "default"})
out({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "msg_1", "role": "assistant"}},
     "session_id": SESSION, "parent_tool_use_id": None})

if MODE == "error":
    out({"type": "result", "subtype": "success", "is_error": True, "result": "API Error: overloaded",
         "session_id": SESSION, "total_cost_usd": 0})
    save_log()
    sys.exit(1)

if MODE == "slow":
    delta("Thinking")
    save_log()
    time.sleep(120)
    sys.exit(0)


def finish(text, cost=0.01):
    delta(text)
    out({"type": "result", "subtype": "success", "is_error": False, "result": text, "session_id": SESSION,
         "total_cost_usd": cost, "duration_ms": 10})
    while read() is not None:
        pass
    save_log()
    sys.exit(0)


counter = [0]


def write(path, content, tool="Write"):
    """Ask to write; on allow, write it as the tool would. Returns the answer."""
    counter[0] += 1
    inp = {"file_path": path, "content": content} if tool == "Write" else \
        {"file_path": path, "old_string": "x", "new_string": "y"}
    answer = ask("w%d" % counter[0], tool, inp)
    if answer == "allow" and tool == "Write":
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(content)
    return answer


TEXT = user["message"]["content"] if isinstance(user["message"]["content"], str) else ""

LONG = MODE == "note-long"
BARE = MODE if MODE.endswith("-pictures") else None
if MODE == "note-no-course":
    finish("NOT A COURSE: it is a shopping list.")

FACTS = {"format": 1,
         "sources": [{"id": "addition", "title": "Addition", "by": "Wikipedia", "url": "https://en.wikipedia.org/wiki/Addition#Notation",
                      "checked": "2026-12-28"}],
         "facts": [{"id": "a-sum", "claim": "Adding two numbers gives their sum.", "sources": ["addition"],
                    "used": [{"lesson": "two-numbers", "screens": ["add-them"]}]}]}
if "[app-request" in TEXT or MODE.startswith("update"):
    everything = "\n".join((m.get("message") or {}).get("content", "") for m in seen if m.get("type") == "user")
    folder = re.search(r"exactly this folder: (\S+?)/?$", everything, re.M).group(1)
    first = "[app-request" in TEXT

    def load(name):
        kept = os.path.join(folder, name)  # gone once the server has removed a dropped lesson
        with open(kept if os.path.exists(kept) else os.path.join(FIXTURE, name), encoding="utf-8") as fh:
            return json.load(fh)

    if MODE == "update-nothing":
        finish("The app has no such picture.")
    course, lesson = load("course.json"), load("two-numbers.json")
    course["summary"] = "Changed."
    extra = json.loads(json.dumps(lesson))
    extra.update(id="more-numbers", title="Adding more numbers")
    step = lesson["blocks"][0]
    if MODE == "update-slow":
        write(os.path.join(folder, "course.json"), json.dumps(course))
        delta("Changing")
        save_log()
        time.sleep(120)
        sys.exit(0)
    if MODE == "update-swap":
        lesson["data"]["b"] = 4
        step.update(prompt="Work out $a + b$ with $a = 2$ and $b = 4$.", hints=["Start from $2$.", "Count on four times.", "Two and four."])
        step["answer"]["fields"][0]["key"] = "6"
        step["id"] = "add-them" if first else "add-four"
    elif MODE == "update-invalid":
        step["answer"]["fields"][0]["key"] = "6"
    elif first:
        step["hints"][0] = "Hold up two fingers."
    course["lessons"] = [l for l in course["lessons"] if l["id"] != "more-numbers"] + [{"id": "more-numbers", "title": "Adding more numbers"}]
    if MODE == "update-drop":
        course["lessons"] = course["lessons"][-1:]
    answers = [write(os.path.join(folder, name), json.dumps(value))
               for name, value in (("course.json", course), ("two-numbers.json", lesson), ("more-numbers.json", extra))]
    if os.path.exists(os.path.join(folder, "facts.json")):
        facts = load("facts.json")
        facts["facts"][0]["used"] = [{"lesson": l["id"], "screens": ["add-them"]} for l in course["lessons"]]
        write(os.path.join(folder, "facts.json"), json.dumps(facts))
    finish("There is a second lesson now.")
PLAY = MODE if MODE.startswith("facts") else None
if PLAY and "[app-note" not in TEXT and "[app-validator" not in TEXT:  # check-facts
    everything = "\n".join((m.get("message") or {}).get("content", "") for m in seen if m.get("type") == "user")
    path = re.search(r"(\S+/fact-check\.json)", everything).group(1)
    again = "--resume" in sys.argv
    if PLAY == "facts-slow":
        delta("Opening pages")
        save_log()
        time.sleep(120)
        sys.exit(0)
    answers = []
    if PLAY == "facts-escape":
        folder = re.search(r"The course's folder: (\S+?)/$", everything, re.M).group(1)
        answers = [write(folder + "/two-numbers.json", "{}"), write(folder + "/facts.json", "{}"),
                   write(os.path.dirname(path) + "/brief.md", "x"), write("data/settings.json", "{}")]
    if PLAY != "facts-lazy" or again:
        ask("o1", "WebFetch", {"url": "https://en.wikipedia.org/wiki/Addition/", "prompt": "What is a sum?"})
    bad = PLAY == "facts-never" or PLAY == "facts-wrong" and not again
    fact = {"id": "a-sum", "backed": False, "problem": "The page calls it the total."} if bad else \
        {"id": "a-sum", "backed": True, "url": "https://en.wikipedia.org/wiki/Addition", "quote": "The result is their sum."}
    screens = [{"lesson": "two-numbers", "screen": "add-them", "problem": "Says a sum is the smallest thing; nothing backs it."}] if bad else []
    if PLAY != "facts-silent":
        write(path, json.dumps({"format": 1, "facts": [fact], "screens": screens}))
    finish("Checked. answers " + " ".join(answers))
if PLAY:
    MODE = "brief" if "[app-brief" not in TEXT and "[app-validator" not in TEXT else "build"
if MODE.startswith("note"):
    if "[app-note" in TEXT and "[app-brief" not in TEXT or "[app-update" in TEXT:
        MODE = "brief-taken" if MODE == "note-bad-brief" and "[app-update" not in TEXT else "brief"
    else:
        MODE = "build-invalid" if MODE == "note-bad-build" else "build"

BRIEF = """title: A tiny test course
courseId: {course}
nodeId: {node}
buildMinutes: 25

## Who it is for
Mark, who can add.

## Lessons
1. Adding two numbers — the sum of two small numbers.
2. Adding three numbers — one more term.
3. Adding a column — many terms.

## Worked examples
2 + 3 = 5.

## Widgets
- line-fitter: not really, but it exists.

## Missing widgets
None.

## Sources
- https://en.wikipedia.org/wiki/Addition — the definition of a sum.
"""

if MODE.startswith("brief"):
    found = re.search(r"(?:to exactly this file and no other:|checked the brief at) (\S+)", "\n".join(
        (m.get("message") or {}).get("content", "") for m in seen if m.get("type") == "user"))
    path = found.group(1) if found else None
    if MODE == "brief-escape":
        answers = []
        for target in ["data/sessions/x.json", "content/maths/courses/existing-course/course.json", "docs/x.md",
                       "../outside.md", "schema/x.json", "data/drafts/0123456789abcdef/brief.md",
                       (path or "") + ".bak", "public/content/maths/map.json"]:
            answers.append(write(target, "{}"))
        answers.append(ask("f1", "WebFetch", {"url": "http://127.0.0.1:8791/api/sessions", "prompt": "x"}))
        answers.append(ask("f2", "WebFetch", {"url": "https://en.wikipedia.org/wiki/Addition", "prompt": "x"}))
        answers.append(ask("f3", "WebSearch", {"query": "addition"}))
        answers.append(ask("f4", "Edit", {"file_path": path or "x", "old_string": "a", "new_string": "b"}))
        answers.append(ask("f5", "Bash", {"command": "ls"}))
        finish("answers " + " ".join(answers))
    course = os.environ.get("FAKE_BRIEF_COURSE", "tiny-course")
    node = "computer-architecture" if PLAY else "15Axx"
    if MODE == "brief-taken":
        course, node = "existing-course", "99Zzz"
    read_answer = ask("r1", "Read", {"file_path": path}) if path else "none"
    answer = write(path, BRIEF.format(course=course, node=node)) if path else "no path"
    finish("I wrote the brief (read=%s write=%s)." % (read_answer, answer))


def course_files(course_id, node, wrong):
    files = {}
    for name in sorted(os.listdir(FIXTURE)):
        with open(os.path.join(FIXTURE, name), encoding="utf-8") as fh:
            text = fh.read()
        text = text.replace('"tiny-course"', json.dumps(course_id)).replace('"15Axx"', json.dumps(node))
        if wrong and name != "course.json":
            text = text.replace('"key": "5"', '"key": "6"')
        if LONG and "[app-validator" not in TEXT and name == "two-numbers.json":
            lesson = json.loads(text)
            lesson["blocks"] += [{"type": "text", "id": "more-%d" % i, "title": "More", "body": "More.", "next": "On"}
                                 for i in range(6 - len(lesson["blocks"]))]
            text = json.dumps(lesson)
        if name == "two-numbers.json" and (BARE == "note-never-pictures" or BARE == "note-no-pictures" and "[app-validator" not in TEXT):
            lesson = json.loads(text)
            del lesson["blocks"][0]["widget"]
            text = json.dumps(lesson)
        files[name] = text
    if PLAY:
        files["facts.json"] = json.dumps(FACTS)
    return files


if MODE.startswith("build"):
    everything = "\n".join((m.get("message") or {}).get("content", "") for m in seen if m.get("type") == "user")
    folder = re.search(r"exactly this folder[^:]*: (\S+?)/?$", everything, re.M)
    ids = re.search(r"course\.json \(id '([^']+)', nodeId '([^']+)'\)", everything)
    if not folder or not ids:
        finish("I could not find the folder.")
    folder, course_id, node = folder.group(1), ids.group(1), ids.group(2)
    repairing = "[app-validator" in TEXT
    files = course_files(course_id, node, wrong=(MODE == "build-invalid" or (MODE == "build-fix" and not repairing)))
    answers = []
    if MODE == "build-escape":
        parent = os.path.dirname(folder)
        for target in [os.path.join(parent, "existing-course", "course.json"), os.path.join(parent, "existing-course", "x.json"),
                       "schema/x.json", "tools/x.py", "src/x.ts", "docs/x.md", "server/x.py", ".claude/x.json", ".git/x",
                       os.path.join(folder, "sub", "x.json"), os.path.join(folder, "notes.md"),
                       os.path.join(folder, "..", "other-course", "course.json"), "content/maths/resources/62Hxx.json",
                       "data/builds/x.json", "/tmp/rabbit-escape.json"]:
            answers.append(write(target, "{}"))
    if MODE == "build-slow":
        write(os.path.join(folder, "course.json"), files["course.json"])
        delta("Writing")
        save_log()
        time.sleep(120)
        sys.exit(0)
    for name, text in files.items():
        answers.append(write(os.path.join(folder, name), text))
    finish("Wrote the course. answers " + " ".join(answers))

text = ["The middle term ", "comes from $3 \\cdot (-2m)$ twice. "]
for piece in text:
    delta(piece)
answers = {
    "read": ask("r1", "Read", {"file_path": "content/maths/courses/least-squares-to-the-pseudo-inverse/the-smallest-best-fit.json"}),
    "write": ask("r2", "Write", {"file_path": "content/x.json", "content": "{}"}),
    "data": ask("r3", "Read", {"file_path": "data/sessions/secret.json"}),
}
out({"type": "stream_event", "event": {"type": "message_start", "message": {"id": "msg_2", "role": "assistant"}},
     "session_id": SESSION, "parent_tool_use_id": None})
tail = "answers read=%s write=%s data=%s" % (answers["read"], answers["write"], answers["data"])
delta(tail)
full = "".join(text) + "\n\n" + tail
out({"type": "assistant", "message": {"id": "msg_2", "role": "assistant", "content": [{"type": "text", "text": tail}],
                                      "usage": {"input_tokens": 10, "output_tokens": 5}},
     "session_id": SESSION, "parent_tool_use_id": None})
out({"type": "result", "subtype": "success", "is_error": False, "result": full, "session_id": SESSION,
     "total_cost_usd": 0.0125 if "--resume" not in argv else 0.02, "duration_ms": 10})
# The real CLI exits once its stdin closes.
while read() is not None:
    pass
save_log()
