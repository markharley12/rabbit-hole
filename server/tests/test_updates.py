"""Tests for updates in server/rabbit_server.py: changing a course that exists
because of feedback, putting it back, and what keeps the phone's record true.

    env -u PYTHONPATH python3 -m unittest discover -s server/tests
"""

import json
import os
import subprocess
import sys
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import rabbit_server as rs  # noqa: E402
from test_feedback import item  # noqa: E402
from test_new_course import OverHttp  # noqa: E402

CHANGE = {"text": "Show it on fingers.", "at": "2026-12-28T10:05:00.000Z"}


class Updates(OverHttp):
    def setUp(self):
        super().setUp()
        self.folder = self.content("courses", "existing-course")
        self.before = rs.folder_hash(self.folder)

    def ask(self, mode, text="Add a second lesson.", course="existing-course", **more):
        os.environ["FAKE_CLAUDE_MODE"] = mode
        return self.api("POST", "/api/update", {"courseId": course, "text": text, **more})

    def settle(self, uid=None):
        """The one update's record once it is over, and its build as the app sees it."""
        for _ in range(600):
            update = self.server.updates.load(uid) if uid else (self.server.updates.all() or [None])[0]
            if update and update["state"] in ("done", "failed") and self.server.build is None:
                return update, self.api("GET", "/api/build?id=" + update["buildId"])[1] if update["buildId"] else None
            time.sleep(0.05)
        self.fail("the update did not finish: %s" % update)

    def wait_writing(self):
        for _ in range(400):
            update = (self.server.updates.all() or [{}])[0]
            build = self.server.builds.load(update["buildId"]) if update.get("buildId") else None
            if build and any("course.json" in line["text"] for line in build["log"]):
                return build
            time.sleep(0.05)
        self.fail("the update did not start writing")

    def said(self, run=0):
        return [m for m in self.runs()[run]["stdin"] if m.get("type") == "user"][0]["message"]["content"]

    def assertAsBefore(self):
        self.assertEqual(rs.folder_hash(self.folder), self.before)

    def lessons(self):
        with open(os.path.join(self.folder, "course.json"), encoding="utf-8") as fh:
            return [l["id"] for l in json.load(fh)["lessons"]]

    def test_feedback_can_ask_for_a_change(self):
        self.assertIn("update", self.api("GET", "/api/state")[1]["accepts"])
        os.environ["FAKE_CLAUDE_MODE"] = "update"
        self.api("POST", "/api/feedback", {"items": [
            item(id="fb-0002-abcdefgh", thumb="up", reason="Short."), item(change=CHANGE)]})
        update, build = self.settle()
        self.assertEqual((update["state"], build["state"], build["update"], build["problems"]), ("done", "done", True, []))
        self.assertEqual(build["report"], "There is a second lesson now.")
        self.assertEqual(self.lessons(), ["two-numbers", "more-numbers"])
        served = os.path.join(self.root, "dist", "content", "maths", "courses", "existing-course", "more-numbers.json")
        self.assertTrue(os.path.isfile(served))
        said = self.said()
        self.assertIn('- after the lesson "Adding two numbers" (two-numbers), thumbs down: "Show it on fingers."', said)
        self.assertIn('- two-numbers: thumbs up; reason: "Short."', said)
        self.assertNotIn("Too many screens", said)  # the reason that goes with the request itself
        argv = self.runs()[0]["argv"]
        prompt = argv[argv.index("--append-system-prompt") + 1]
        self.assertIn("Ids carry his progress", prompt)
        self.assertIn("course-authoring", prompt)

    def test_a_request_sent_twice_counts_once_and_a_new_one_again(self):
        os.environ["FAKE_CLAUDE_MODE"] = "update-nothing"
        for at in ("2026-12-28T10:05:00.000Z", "2026-12-28T10:06:00.000Z"):  # a thumb changed later sends it again
            self.api("POST", "/api/feedback", {"items": [item(change=CHANGE, at=at)]})
            self.settle()
        self.assertEqual(len(self.server.updates.all()), 1)
        self.api("POST", "/api/feedback", {"items": [item(change=dict(CHANGE, at="2026-12-29T10:00:00.000Z"), at="2026-12-29T10:00:00.000Z")]})
        self.assertEqual(len(self.server.updates.all()), 2)

    def test_requests_for_one_course_that_waits_are_done_together(self):
        self.server.turn_lock.acquire()
        try:
            first = self.ask("update", "One.")[1]
            # The worker already holds the first; whatever still waits is joined.
            second = self.ask("update", "Two.", lessonId="two-numbers")[1]
            self.assertEqual(first, second)
            pending = self.api("GET", "/api/pending")[1]["courses"]
            self.assertEqual([(p["state"], p["update"], p["place"], p["title"]) for p in pending], [("waiting", True, 1, "A tiny test course")])
        finally:
            self.server.turn_lock.release()
        self.settle()
        self.assertIn('about the course as a whole: "One."', self.said())
        self.assertIn('(two-numbers): "Two."', self.said())
        done = self.api("GET", "/api/pending")[1]["courses"][0]
        self.assertEqual((done["state"], done["draftId"], done["courseId"]), ("done", done["buildId"], "existing-course"))

    def test_the_old_version_can_be_put_back(self):
        self.ask("update")
        _, build = self.settle()
        self.assertTrue(build["canUndo"])
        self.assertEqual(self.api("POST", "/api/update/undo", {"buildId": build["id"]}), (200, {"ok": True}))
        self.assertAsBefore()
        self.assertFalse(os.path.exists(os.path.join(self.root, "dist", "content", "maths", "courses", "existing-course", "more-numbers.json")))
        after = self.api("GET", "/api/build?id=" + build["id"])[1]
        self.assertEqual((after["undone"], after["canUndo"]), (True, False))
        self.assertEqual(self.api("POST", "/api/update/undo", {"buildId": build["id"]})[0], 409)

    def test_later_work_is_never_undone_by_mistake(self):
        self.ask("update")
        _, build = self.settle()
        with open(os.path.join(self.folder, "course.json"), "a", encoding="utf-8") as fh:
            fh.write("\n")
        status, answer = self.api("POST", "/api/update/undo", {"buildId": build["id"]})
        self.assertEqual((status, answer["error"][:26]), (409, "The course has changed sin"))
        self.assertIn("more-numbers", self.lessons())

    def test_an_update_that_never_passes_leaves_the_course_alone(self):
        self.ask("update-invalid")
        update, build = self.settle()
        self.assertEqual((update["state"], build["state"], build["round"]), ("failed", "failed", rs.BUILD_REPAIRS))
        self.assertAsBefore()
        self.assertTrue(os.path.isdir(os.path.join(self.root, "data", "drafts", build["draftId"], "failed-course")))
        self.assertTrue(build["canRetry"])
        os.environ["FAKE_CLAUDE_MODE"] = "update"
        self.assertEqual(self.api("POST", "/api/update/retry", {"buildId": build["id"]})[0], 200)
        update, build = self.settle(update["id"])
        self.assertEqual(update["state"], "done")
        self.assertEqual(self.api("POST", "/api/update/retry", {"buildId": build["id"]})[0], 409)

    def test_nothing_changed_is_said_with_the_reason(self):
        self.ask("update-nothing")
        _, build = self.settle()
        self.assertEqual((build["state"], build["problems"]), ("failed", ["Nothing was changed. The app has no such picture."]))

    def test_another_question_under_an_old_id_goes_back(self):
        self.ask("update-swap")
        _, build = self.settle()
        self.assertEqual((build["state"], build["round"]), ("done", 1))
        self.assertIn("two-numbers.json, add-them: it asks something else", self.said(1))
        with open(os.path.join(self.folder, "two-numbers.json"), encoding="utf-8") as fh:
            self.assertEqual(json.load(fh)["blocks"][0]["id"], "add-four")

    def test_a_dropped_lesson_is_asked_about_once_and_its_file_removed(self):
        self.ask("update-drop")
        _, build = self.settle()
        self.assertEqual((build["state"], build["round"]), ("done", 1))
        self.assertIn("the lesson 'two-numbers'", self.said(1))
        self.assertEqual(sorted(os.listdir(self.folder)), ["course.json", "more-numbers.json"])

    def test_stopping_puts_the_course_back(self):
        self.ask("update-slow")
        build = self.wait_writing()
        for _ in range(100):
            if rs.folder_hash(self.folder) != self.before:
                break
            time.sleep(0.05)
        self.api("POST", "/api/build/stop", {"buildId": build["id"]})
        update, build = self.settle()
        self.assertEqual((update["state"], build["state"], build["canRetry"]), ("failed", "stopped", True))
        self.assertAsBefore()

    def test_a_restart_puts_the_course_back_and_tries_again(self):
        self.ask("update")
        update, build = self.settle()
        # As it would be had the PC stopped in the middle.
        record = self.server.builds.load(build["id"])
        self.server.builds.save(dict(record, state="running"))
        self.server.updates.save(dict(update, state="building"))
        self.server.closing = True
        rs.recover_builds(self.server)
        self.assertAsBefore()
        rs.recover_updates(self.server)
        self.assertEqual(self.server.updates.load(update["id"])["state"], "queued")
        self.server.builds.save(dict(record, state="failed", interrupted=True))
        self.server.updates.save(dict(update, state="building", tries=rs.UPDATE_TRIES))
        rs.recover_updates(self.server)
        self.assertEqual(self.server.updates.load(update["id"])["state"], "failed")

    def test_every_fact_is_checked_again(self):
        os.environ["FAKE_CLAUDE_MODE"] = "facts"
        self.api("POST", "/api/note", {"id": "n1", "text": "Topic: Sums"})
        for _ in range(600):
            if self.api("GET", "/api/note?id=n1")[1]["state"] == "done":
                break
            time.sleep(0.05)
        runs = len(self.runs())
        self.ask("facts", course="tiny-course")
        update, build = self.settle()
        self.assertEqual((update["field"], build["state"], build["problems"]), ("everything-else", "done", []))
        self.assertIn("1 facts checked against 1 pages", [line["text"] for line in build["log"]])
        self.assertEqual(len(self.runs()) - runs, 2)
        # It is still a short course from a note.
        self.assertIn("at most %d screens" % rs.NOTE_SCREENS, self.said(runs))
        self.assertIn("Topic: Sums", self.said(runs))

    def test_refusals(self):
        for body, status in [({"courseId": "gone", "text": "x"}, 404), ({"courseId": "../x", "text": "x"}, 404), ({"text": "x"}, 404),
                             ({"courseId": "existing-course"}, 400), ({"courseId": "existing-course", "text": " "}, 400),
                             ({"courseId": "existing-course", "text": "x" * (rs.MAX_REASON + 1)}, 400),
                             ({"courseId": "existing-course", "text": "x", "lessonId": "../x"}, 400)]:
            with self.subTest(body=str(body)[:60]):
                self.assertEqual(self.api("POST", "/api/update", body)[0], status)
        for route in ("retry", "undo"):
            self.assertEqual(self.api("POST", "/api/update/" + route, {"buildId": "x"})[0], 400)
            self.assertEqual(self.api("POST", "/api/update/" + route, {"buildId": "0" * 16})[0], 404)
        self.assertIsNone(rs.validate_feedback(item(change={"text": " ", "at": "x"})))
        self.assertIsNone(rs.validate_feedback(item(change="yes")))
        # Feedback on a course that is gone is kept, with nothing to update.
        self.assertEqual(self.api("POST", "/api/feedback", {"items": [item(courseId="gone", change=CHANGE)]})[1]["refused"], [])
        self.assertEqual(self.server.updates.all(), [])


class CourseInGit(Updates):
    """The same, in a clone where git tracks the course: every test above, with the repo's files never touched."""

    def setUp(self):
        super().setUp()
        for args in (["init", "-q"], ["add", "content"],
                     ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "c"]):
            subprocess.run(["git"] + args, cwd=self.root, check=True, capture_output=True)
        self.tracked = self.folder
        self.folder = os.path.join(self.root, "local-content", "maths", "courses", "existing-course")

    def tearDown(self):
        try:
            self.assertEqual(rs.folder_hash(self.tracked), self.before)
            changed = subprocess.run(["git", "status", "--porcelain", "-uall", "content", "local-content"], cwd=self.root, capture_output=True, text=True).stdout
            self.assertEqual(changed, "")
        finally:
            super().tearDown()

    def assertAsBefore(self):
        self.assertFalse(os.path.exists(self.folder))
        self.assertEqual(self.server.library.course_folders()["existing-course"], self.tracked)

    def test_a_second_change_builds_on_the_first_and_each_can_be_undone(self):
        self.ask("update")
        update, first = self.settle()
        once = rs.folder_hash(self.folder)
        uid = self.ask("update-swap")[1]["updateId"]
        _, second = self.settle(uid)
        self.assertEqual(second["state"], "done")
        self.assertNotEqual(rs.folder_hash(self.folder), once)
        self.assertEqual(self.api("POST", "/api/update/undo", {"buildId": first["id"]})[0], 409)
        self.assertEqual(self.api("POST", "/api/update/undo", {"buildId": second["id"]})[0], 200)
        self.assertEqual(rs.folder_hash(self.folder), once)
        self.assertEqual(self.api("POST", "/api/update/undo", {"buildId": first["id"]})[0], 200)
        self.assertAsBefore()

    def test_the_tutor_reads_the_changed_copy(self):
        self.ask("update")
        self.settle()
        self.assertEqual(rs.course_files("existing-course", "more-numbers", self.root)["lesson"],
                         "local-content/maths/courses/existing-course/more-numbers.json")


class WhatIsAsked(unittest.TestCase):
    """Which edits keep a solved screen solved."""

    def test_each_kind(self):
        step = {"type": "step", "prompt": "a", "answer": {"fields": [{"name": "s", "label": "x", "key": "5"}], "verify": "a"}}
        choice = {"type": "choice", "options": [{"id": "a", "text": "A", "correct": True}, {"id": "b", "text": "B", "correct": False}]}
        order = {"type": "order", "items": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}]}

        def changed(block, change):
            copy = json.loads(json.dumps(block))
            change(copy)
            return rs.what_is_asked(copy) != rs.what_is_asked(block)

        self.assertFalse(changed(step, lambda b: b.update(prompt="b", hints=["c"])))
        self.assertTrue(changed(step, lambda b: b["answer"]["fields"][0].update(key="6")))
        self.assertFalse(changed(choice, lambda b: (b["options"].reverse(), b["options"][0].update(text="C"))))
        self.assertTrue(changed(choice, lambda b: b["options"][1].update(correct=True)))
        self.assertFalse(changed(order, lambda b: b["items"][0].update(text="C")))
        self.assertTrue(changed(order, lambda b: b["items"].reverse()))
        sort = {"type": "sort", "items": [{"id": "a", "text": "A", "group": "x"}, {"id": "b", "text": "B", "group": "y"}]}
        self.assertFalse(changed(sort, lambda b: (b["items"].reverse(), b["items"][0].update(text="C"))))
        self.assertTrue(changed(sort, lambda b: b["items"][0].update(group="y")))
        self.assertTrue(changed(step, lambda b: b.update(type="text")))


if __name__ == "__main__":
    unittest.main()
