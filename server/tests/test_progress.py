"""Tests for the copy of a device's progress in server/rabbit_server.py:
POST and GET /api/progress, data/progress/<device>.json.

    env -u PYTHONPATH python3 -m unittest discover -s server/tests
"""

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import rabbit_server as rs  # noqa: E402
from test_new_course import OverHttp  # noqa: E402

PHONE = "a" * 32
LAPTOP = "b" * 32
RECORD = {"format": 1, "lessons": {"one": {"at": 2, "done": False, "started": "2027-01-02T10:00:00.000Z", "steps": {}}}}


class OverHttpProgress(OverHttp):
    def send(self, entries, device=PHONE, label="Android phone"):
        return self.api("POST", "/api/progress", {"device": device, "label": label, "entries": entries})

    def devices(self):
        status, body = self.api("GET", "/api/progress")
        self.assertEqual(status, 200)
        return {d["device"]: d for d in body["devices"]}

    def test_state_accepts_progress(self):
        self.assertIn("progress", self.api("GET", "/api/state")[1]["accepts"])

    def test_nothing_kept_yet(self):
        self.assertEqual(self.devices(), {})

    def test_kept_by_device_and_never_taken_out(self):
        self.assertEqual(self.send({"progress:a-course": RECORD, "review": {"format": 1, "items": {}}}),
                         (200, {"saved": ["progress:a-course", "review"], "refused": []}))
        newer = {"format": 1, "lessons": {}, "updated": "later"}
        self.send({"progress:b-course": newer})
        self.send({"progress:a-course": newer}, device=LAPTOP, label="Linux computer")
        devices = self.devices()
        self.assertEqual(set(devices), {PHONE, LAPTOP})
        self.assertEqual(devices[PHONE]["label"], "Android phone")
        self.assertEqual(devices[PHONE]["entries"], {"progress:a-course": RECORD, "review": {"format": 1, "items": {}}, "progress:b-course": newer})
        self.assertEqual(devices[LAPTOP]["entries"], {"progress:a-course": newer})

    def test_a_copy_larger_than_other_requests_may_be(self):
        big = {"format": 1, "lessons": {}, "pad": "x" * (rs.MAX_BODY * 3)}
        self.assertEqual(self.send({"progress:big-course": big})[0], 200)
        self.assertEqual(self.api("POST", "/api/feedback", {"items": [], "pad": "x" * (rs.MAX_BODY + 1)})[0], 413)

    def test_what_is_not_progress_is_refused(self):
        status, body = self.send({"progress:a-course": RECORD, "progress:../../etc": RECORD, "scratch:a:b": RECORD,
                                  "progress:text": "not an object", "progress:old": {"format": 2}})
        self.assertEqual((status, body["saved"]), (200, ["progress:a-course"]))
        self.assertEqual(body["refused"], ["progress:../../etc", "progress:old", "progress:text", "scratch:a:b"])
        self.assertEqual(list(self.devices()[PHONE]["entries"]), ["progress:a-course"])
        for bad in [{"device": "../x", "label": "x", "entries": {"review": RECORD}}, {"device": PHONE, "label": "", "entries": {"review": RECORD}},
                    {"device": PHONE, "label": "x", "entries": {}}, {"device": PHONE, "label": "x", "entries": []}]:
            with self.subTest(bad=bad):
                self.assertEqual(self.api("POST", "/api/progress", bad)[0], 400)

    def test_a_broken_file_is_passed_over(self):
        self.send({"progress:a-course": RECORD})
        with open(os.path.join(self.root, "data", "progress", LAPTOP + ".json"), "w", encoding="utf-8") as fh:
            fh.write("{ broken")
        self.assertEqual(set(self.devices()), {PHONE})


if __name__ == "__main__":
    unittest.main()
