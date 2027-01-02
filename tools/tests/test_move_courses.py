import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import move_courses  # noqa: E402

MAP = {"root": {"id": "top", "name": "Top", "children": [
    {"id": "area", "name": "Area", "children": [{"id": "caches", "name": "Caches"}, {"id": "memory", "name": "Memory"}]}]}}


class MoveCourses(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        (self.root / "public/content/other").mkdir(parents=True)
        (self.root / "public/content/other/map.json").write_text(json.dumps(MAP))
        self.git("init", "-q")
        self.shared = self.course("shared")
        self.git("add", "content")
        self.mine = self.course("mine")
        self.also = self.course("also")

    def git(self, *args):
        subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True)

    def course(self, course_id):
        path = self.root / "content/other/courses" / course_id / "course.json"
        path.parent.mkdir(parents=True)
        path.write_text(json.dumps({"id": course_id, "nodeId": "area", "title": "Área of " + course_id,
                                    "lessons": [{"id": "one", "title": "One"}]}, indent=4, ensure_ascii=False) + "\n")
        return path

    def run_tool(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = move_courses.main(list(args), self.root)
        return code, out.getvalue(), err.getvalue()

    def test_lists_only_untracked_courses_with_the_sections_inside(self):
        code, out, _ = self.run_tool()
        self.assertEqual(code, 0)
        self.assertIn("could go to: caches, memory", out)
        self.assertIn("mine: Área of mine", out)
        self.assertNotIn("shared", out)

    def test_moves_by_changing_node_id_alone_and_can_undo(self):
        before = self.mine.read_text()
        code, out, _ = self.run_tool("mine=caches", "also=memory")
        self.assertEqual(code, 0)
        self.assertEqual(self.mine.read_text(), before.replace('"nodeId": "area"', '"nodeId": "caches"'))
        undo = out.split("move_courses.py ")[1].split()
        self.assertEqual(self.run_tool(*undo)[0], 0)
        self.assertEqual(self.mine.read_text(), before)

    def test_one_bad_move_stops_them_all(self):
        before = self.mine.read_text()
        for bad in ("also=nowhere", "shared=caches", "missing=caches", "also"):
            code, _, err = self.run_tool("mine=caches", bad)
            self.assertEqual(code, 1, bad)
            self.assertIn("Nothing was moved", err)
        self.assertEqual(self.mine.read_text(), before)


if __name__ == "__main__":
    unittest.main()
