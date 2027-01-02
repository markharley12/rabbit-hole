"""Tests for tools/validate_courses.py (needs sympy and jsonschema):

    env -u PYTHONPATH python3 -m unittest discover -s tools/tests -v
"""

import contextlib
import datetime
import io
import json
import shutil
import socket
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import sympy as sp  # noqa: E402

import validate_courses as vc  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
COURSE_ID = "least-squares-to-the-pseudo-inverse"


def copy_fixture_content(target: Path) -> None:
    """The real content, cut to the first course and the 15Axx reading: these tests count what
    they publish, so later courses and reading files, in any subject and whether or not they are
    in git, must not change the fixture."""
    shutil.copytree(ROOT / "content" / "maths", target / "maths")
    for course in (target / "maths" / "courses").iterdir():
        if course.name != COURSE_ID:
            shutil.rmtree(course)
    for reading in (target / "maths" / "resources").glob("*.json"):
        if reading.name != "15Axx.json":
            reading.unlink()
def copy_maps(public: Path):
    """The maps of every subject, as the app ships them."""
    for field in vc.load_subjects(ROOT / "schema"):
        (public / "content" / field).mkdir(parents=True)
        shutil.copyfile(ROOT / "public" / "content" / field / "map.json", public / "content" / field / "map.json")


COURSE = ROOT / "content" / "maths" / "courses" / COURSE_ID
CPU_COURSE = ROOT / "content" / "everything-else" / "courses" / "how-a-cpu-runs-a-program"


class Grammar(unittest.TestCase):
    """Keys mean the same as in src/lesson/expr.ts, and nothing is evaluated."""

    def test_keys(self):
        cases = {
            "-2": sp.Integer(-2),
            "5/2": sp.Rational(5, 2),
            "0.6": sp.Rational(3, 5),
            "−2": sp.Integer(-2),
            "sqrt(15)": sp.sqrt(15),
            "√15": sp.sqrt(15),
            "2sqrt(5)": 2 * sp.sqrt(5),
            "1/sqrt(5)": 1 / sp.sqrt(5),
            "-2^2": sp.Integer(-4),
            "2^-1": sp.Rational(1, 2),
            "(1+2)(3+4)": sp.Integer(21),
            "3²": sp.Integer(9),
        }
        for text, value in cases.items():
            with self.subTest(text=text):
                self.assertEqual(sp.simplify(vc.parse_key(text, []) - value), 0)

    def test_expression_keys(self):
        m = sp.Symbol("m")
        self.assertEqual(sp.expand(vc.parse_key("5m^2 - 12m + 9", ["m"]) - (5 * m**2 - 12 * m + 9)), 0)
        # As in the app: letters run together are a product, undeclared letters are refused.
        c = sp.Symbol("c")
        self.assertEqual(vc.parse_key("2cm", ["c", "m"]), 2 * c * m)
        with self.assertRaises(vc.ExprError):
            vc.parse_key("3 - 2c", ["m"])

    def test_refuses_anything_that_is_not_the_grammar(self):
        for text in ["__import__('os')", "A1.T", "lambda: 1", "x[0]", "1; 2", "open('f')", "2 3", "sqrt 5"]:
            with self.subTest(text=text), self.assertRaises(vc.ExprError):
                vc.parse_verify(text, [], {"A1": sp.eye(2)})

    def test_verify_functions(self):
        data = {"A2": vc.to_sympy([[1, 2], [1, 2], [1, 2]]), "b": vc.to_sympy([1, 2, 6])}
        self.assertEqual(list(vc.parse_verify("pinv(A2)*b", [], data)), [sp.Rational(3, 5), sp.Rational(6, 5)])
        self.assertEqual(list(vc.parse_verify("eigs(tr(A2)*A2)", [], data)), [15, 0])
        self.assertEqual(vc.parse_verify("sv(A2, 1)", [], data), sp.sqrt(15))
        self.assertEqual(list(vc.parse_verify("rsv(A2, 2)", [], data)), [2 / sp.sqrt(5), -1 / sp.sqrt(5)])
        self.assertEqual(vc.parse_verify("entry(tr(A2)*A2, 2, 2)", [], data), 12)
        self.assertEqual(vc.parse_verify("argmin(5*m^2 - 12*m + 9, m)", [], data), sp.Rational(6, 5))
        with self.assertRaises(vc.ExprError):
            vc.parse_verify("nullvec(tr(A2)*A2 - tr(A2)*A2)", [], data)


class Content(unittest.TestCase):
    """The validator against the real course, and against broken copies of it."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.content = self.tmp / "content"
        copy_fixture_content(self.content)
        self.public = self.tmp / "public"
        copy_maps(self.public)
        self.course = self.content / "maths" / "courses" / COURSE_ID

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def edit(self, name, change):
        path = self.course / f"{name}.json"
        document = json.loads(path.read_text())
        change(document)
        path.write_text(json.dumps(document, ensure_ascii=False))

    def errors(self):
        report, _ = vc.validate(self.content, self.public, ROOT / "schema")
        return report.errors

    def assertFails(self, needle):
        errors = self.errors()
        # jsonschema words an empty list differently across versions.
        needles = (needle, "should be non-empty") if needle == "is too short" else (needle,)
        self.assertTrue(any(n in e for e in errors for n in needles), f"no error containing {needle!r} in {errors}")

    def test_the_real_course_passes(self):
        self.assertEqual(self.errors(), [])

    def test_five_lessons_of_five_to_seven_steps(self):
        course = json.loads((COURSE / "course.json").read_text())
        self.assertEqual(course["nodeId"], "15Axx")
        self.assertEqual(len(course["lessons"]), 5)
        for entry in course["lessons"]:
            lesson = json.loads((COURSE / f"{entry['id']}.json").read_text())
            steps = [b for b in lesson["blocks"] if b["type"] == "step"]
            self.assertTrue(5 <= len(steps) <= 7, f"{entry['id']} has {len(steps)} steps")

    def test_his_open_task_has_the_checked_answer(self):
        # docs/seed-context.md section 3: c = 0.6, m = 1.2, ‖p‖² = 1.8 (numpy, 15 Nov 2026).
        lesson = json.loads((COURSE / "the-smallest-best-fit.json").read_text())
        keys = {b["id"]: [f["key"] for f in b["answer"]["fields"]] for b in lesson["blocks"] if b["type"] == "step"}
        self.assertEqual(keys["minimise"], ["6/5"])
        self.assertEqual(keys["find-c"], ["3/5"])
        self.assertEqual(keys["its-size"], ["9/5"])

    def test_a_wrong_key_is_caught(self):
        self.edit("the-smallest-best-fit", lambda d: d["blocks"][3]["answer"]["fields"][0].update(key="0.61"))
        self.assertFails("the key does not match verify: sympy gives 3/5")

    def test_a_key_right_only_up_to_sign_needs_accept_negated(self):
        def flip(d):
            answer = next(b for b in d["blocks"] if b["id"] == "best-fit-residual")["answer"]
            answer.pop("accept")
            answer.pop("acceptNote")
            for f in answer["fields"]:
                f["key"] = f"-({f['key']})"

        self.edit("normal-equations-from-your-points", flip)
        self.assertFails("the key does not match verify")

    def test_an_unknown_widget_and_bad_params_are_caught(self):
        self.edit("dependent-columns", lambda d: d["blocks"][-1]["widget"].update(name="no-such-widget"))
        self.assertFails("no widget called 'no-such-widget'")

    def test_bad_widget_params_are_caught(self):
        self.edit("dependent-columns", lambda d: d["blocks"][-1]["widget"]["params"].update(mode="sideways"))
        self.assertFails("dependent-columns params")

    def test_the_node_must_exist(self):
        self.edit("course", lambda d: d.update(nodeId="99Zxx"))
        self.assertFails("nodeId '99Zxx' is not a node")

    def copy_course(self, new_id):
        target = self.course.parent / new_id
        shutil.copytree(self.course, target)
        document = json.loads((target / "course.json").read_text())
        document["id"] = new_id
        (target / "course.json").write_text(json.dumps(document, ensure_ascii=False))
        return target

    def test_two_courses_may_share_a_node(self):
        self.copy_course("a-second-course")
        self.assertEqual(self.errors(), [])
        _, found = vc.validate(self.content, self.public, ROOT / "schema")
        self.assertEqual([c["nodeId"] for _, c in found["maths"]], ["15Axx", "15Axx"])

    def test_the_folder_must_be_named_after_the_course_id(self):
        self.course.rename(self.course.parent / "15Axx")
        self.assertFails("the folder must be named after the course id")

    def test_course_ids_must_be_unique(self):
        target = self.copy_course("a-second-course")
        document = json.loads((target / "course.json").read_text())
        document["id"] = COURSE_ID
        (target / "course.json").write_text(json.dumps(document))
        self.assertFails(f"course id '{COURSE_ID}' is used twice")

    def test_lessons_and_files_must_match(self):
        (self.course / "stray.json").write_text("{}")
        self.assertFails("stray.json: is not listed")
        (self.course / "dependent-columns.json").unlink()
        self.assertFails("has no file dependent-columns.json")

    def test_schema_errors_are_reported(self):
        self.edit("dependent-columns", lambda d: d["blocks"][0].pop("hints"))
        self.assertFails("'hints' is a required property")

    def test_a_hint_that_gives_the_answer_away(self):
        self.edit("the-smallest-best-fit", lambda d: d["blocks"][3]["hints"].__setitem__(0, "It comes to $0.6$."))
        self.assertFails("hint 1 gives away the key '0.6'")

    def test_a_known_slip_that_is_the_right_answer(self):
        self.edit(
            "normal-equations-from-your-points",
            lambda d: next(b for b in d["blocks"] if b["id"] == "solve-normal-equations")["answer"]["slips"][0].update(when={"m": "2.5"}),
        )
        self.assertFails("slip 0 lists a right answer for m")

    def test_raw_html_and_broken_links(self):
        self.edit("dependent-columns", lambda d: d["blocks"][0].update(why="<b>bold</b> and $a < b$"))
        self.assertFails("raw HTML")
        self.edit("dependent-columns", lambda d: d["blocks"][0].update(why="See [this](lesson:nowhere)."))
        self.assertFails("link 'lesson:nowhere' does not resolve")

    def test_good_links_resolve(self):
        self.edit("dependent-columns", lambda d: d["blocks"][0].update(why="See [it](lesson:the-smallest-best-fit) on [the map](node:15Axx)."))
        self.assertEqual(self.errors(), [])

    # ---- tunnels between courses (course.json "tunnels")

    def tunnels(self, course_dir, *tunnels):
        path = course_dir / "course.json"
        document = json.loads(path.read_text())
        document["tunnels"] = [{"to": to, "kind": kind, "why": "It uses the same idea."} for to, kind in tunnels]
        path.write_text(json.dumps(document, ensure_ascii=False))

    def test_tunnels_between_real_courses_pass(self):
        second = self.copy_course("a-second-course")
        self.tunnels(second, (COURSE_ID, "needs"))
        self.tunnels(self.course, ("a-second-course", "related"))
        self.assertEqual(self.errors(), [])

    def test_a_tunnel_must_name_a_course_that_exists(self):
        self.tunnels(self.course, ("no-such-course", "needs"))
        self.assertFails("to 'no-such-course' is not a course in this field")

    def test_a_course_cannot_tunnel_to_itself(self):
        self.tunnels(self.course, (COURSE_ID, "related"))
        self.assertFails("cannot have a tunnel to itself")

    def test_a_tunnel_to_the_same_course_twice_is_caught(self):
        second = self.copy_course("a-second-course")
        self.tunnels(second, (COURSE_ID, "needs"), (COURSE_ID, "related"))
        self.assertFails(f"a second tunnel to '{COURSE_ID}'")

    def test_needs_tunnels_may_not_form_a_loop(self):
        second = self.copy_course("a-second-course")
        third = self.copy_course("a-third-course")
        self.tunnels(self.course, ("a-second-course", "needs"))
        self.tunnels(second, ("a-third-course", "needs"))
        self.assertEqual(self.errors(), [])
        self.tunnels(third, (COURSE_ID, "needs"))
        self.assertFails("the `needs` tunnels form a loop")
        # Two courses that need each other are the shortest loop.
        self.tunnels(third)
        self.tunnels(second, (COURSE_ID, "needs"))
        self.assertFails("the `needs` tunnels form a loop")

    def test_related_tunnels_may_point_both_ways(self):
        second = self.copy_course("a-second-course")
        self.tunnels(self.course, ("a-second-course", "related"))
        self.tunnels(second, (COURSE_ID, "related"))
        self.assertEqual(self.errors(), [])

    def test_at_most_five_tunnels_a_kind_and_a_short_reason(self):
        for name in ("c-one", "c-two", "c-three", "c-four", "c-five", "c-six"):
            self.copy_course(name)
        names = ("c-one", "c-two", "c-three", "c-four", "c-five", "c-six")
        self.tunnels(self.course, *[(n, "related") for n in names])
        self.assertFails("is too long")
        self.tunnels(self.course, *[(n, "related") for n in names[:5]])
        self.assertEqual(self.errors(), [])
        self.edit("course", lambda d: d["tunnels"][0].update(why="w" * 161))
        self.assertFails("is too long")
        self.edit("course", lambda d: d["tunnels"][0].update(why="Fine.", kind="after"))
        self.assertFails("course.json")

    def test_tunnels_are_published_in_the_index(self):
        second = self.copy_course("a-second-course")
        self.tunnels(second, (COURSE_ID, "needs"))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        index = json.loads((self.public / "content" / "maths" / "courses" / "index.json").read_text())
        entry = next(c for c in index["courses"] if c["id"] == "a-second-course")
        self.assertEqual(entry["tunnels"][0]["to"], COURSE_ID)

    def test_the_real_pca_course_needs_least_squares(self):
        pca = json.loads((ROOT / "content/maths/courses/principal-components-from-the-svd/course.json").read_text())
        self.assertEqual([(t["to"], t["kind"]) for t in pca["tunnels"]], [(COURSE_ID, "needs")])

    # ---- the cheat sheet (cheatsheet.json beside course.json)

    def sheet(self, change):
        path = self.course / "cheatsheet.json"
        document = json.loads(path.read_text())
        change(document)
        path.write_text(json.dumps(document, ensure_ascii=False))

    def first_item(self, **fields):
        return lambda d: d["sections"][0]["items"][0].update(fields)

    def test_the_real_cheat_sheet_is_in_range(self):
        sheet = json.loads((COURSE / "cheatsheet.json").read_text())
        items = [i for s in sheet["sections"] for i in s["items"]]
        self.assertTrue(3 <= len(sheet["sections"]) <= 5)
        self.assertTrue(10 <= len(items) <= 16, len(items))

    def test_a_course_without_a_cheat_sheet_is_fine(self):
        (self.course / "cheatsheet.json").unlink()
        self.assertEqual(self.errors(), [])

    def test_cheat_sheet_schema_errors_are_reported(self):
        self.sheet(lambda d: d["sections"][0]["items"][0].pop("formula"))
        self.assertFails("'formula' is a required property")
        self.sheet(self.first_item(formula="$x$", extra=1))
        self.assertFails("cheatsheet.json")
        self.sheet(self.first_item(name="N" * 51))
        self.assertFails("is too long")

    def test_cheat_sheet_limits(self):
        cases = [
            (lambda d: d.update(sections=[]), "is too short"),
            (lambda d: d.update(sections=d["sections"][:1] * 9), "is too long"),
            (lambda d: d["sections"][0].update(items=[]), "is too short"),
            (lambda d: d["sections"][0].update(items=d["sections"][0]["items"][:1] * 11), "is too long"),
            (self.first_item(when="w" * 201), "is too long"),
        ]
        for change, message in cases:
            with self.subTest(message=message):
                shutil.copyfile(COURSE / "cheatsheet.json", self.course / "cheatsheet.json")
                self.sheet(change)
                self.assertFails(message)

    def test_cheat_sheet_item_ids_must_be_unique(self):
        self.sheet(lambda d: d["sections"][1]["items"][0].update(id=d["sections"][0]["items"][0]["id"]))
        self.assertFails("item id repeats")

    def test_cheat_sheet_lesson_must_be_one_of_the_courses(self):
        self.sheet(self.first_item(lesson="no-such-lesson"))
        self.assertFails("lesson 'no-such-lesson' is not a lesson of this course")

    def test_cheat_sheet_markdown_is_checked_like_a_lesson(self):
        self.sheet(self.first_item(formula="<b>r</b>"))
        self.assertFails("raw HTML")
        self.sheet(self.first_item(formula="$r = b - Ax"))
        self.assertFails("an unmatched $")
        self.sheet(self.first_item(when="See [it](lesson:nowhere)."))
        self.assertFails("link 'lesson:nowhere' does not resolve")
        self.sheet(self.first_item(formula="$r$", when="See [it](lesson:dependent-columns)."))
        self.assertEqual(self.errors(), [])

    def test_cue_is_optional_limited_and_checked_like_other_markdown(self):
        self.sheet(self.first_item(cue="The residual of a fit, in terms of $A$, $x$ and $b$"))
        self.assertEqual(self.errors(), [])
        self.sheet(self.first_item(cue="c" * 161))
        self.assertFails("is too long")
        self.sheet(self.first_item(cue="The $r"))
        self.assertFails("an unmatched $")
        self.sheet(self.first_item(cue="<b>r</b> of a fit"))
        self.assertFails("raw HTML")

    def test_every_real_cheat_sheet_item_has_a_cue(self):
        for name in ("least-squares-to-the-pseudo-inverse", "principal-components-from-the-svd"):
            path = ROOT / "content/maths/courses" / name / "cheatsheet.json"
            for section in json.loads(path.read_text())["sections"]:
                for item in section["items"]:
                    self.assertIn("cue", item, f"{path.parent.name}/{item['id']}")

    def test_a_broken_cheat_sheet_stops_publishing(self):
        self.sheet(self.first_item(lesson="no-such-lesson"))
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 1)
        self.assertFalse((self.public / "content" / "maths" / "courses").exists())

    def test_publish_copies_the_cheat_sheet_and_flags_it_in_the_index(self):
        self.copy_course("a-second-course")
        (self.content / "maths" / "courses" / "a-second-course" / "cheatsheet.json").unlink()
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        published = self.public / "content" / "maths" / "courses"
        self.assertEqual((published / COURSE_ID / "cheatsheet.json").read_bytes(), (self.course / "cheatsheet.json").read_bytes())
        self.assertFalse((published / "a-second-course" / "cheatsheet.json").exists())
        flags = {c["id"]: c.get("cheatsheet") for c in json.loads((published / "index.json").read_text())["courses"]}
        self.assertEqual(flags, {COURSE_ID: True, "a-second-course": None})
        # The flag belongs to the index only; course.json stays as written.
        self.assertNotIn("cheatsheet", json.loads((published / COURSE_ID / "course.json").read_text()))

    # ---- steps marked for spaced review (`review: true`)

    def publish_index(self):
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        published = self.public / "content" / "maths" / "courses"
        return {c["id"]: c for c in json.loads((published / "index.json").read_text())["courses"]}, published

    def test_the_real_course_marks_one_to_three_steps_per_lesson(self):
        index, _ = self.publish_index()
        marked = index[COURSE_ID]["review"]
        per_lesson = {}
        for entry in marked:
            per_lesson[entry["lesson"]] = per_lesson.get(entry["lesson"], 0) + 1
        self.assertEqual(set(per_lesson), {e["id"] for e in index[COURSE_ID]["lessons"]})
        self.assertTrue(all(1 <= n <= 3 for n in per_lesson.values()), per_lesson)

    def test_publish_lists_marked_steps_in_the_index_only(self):
        self.copy_course("a-second-course")
        # Unmark every step of the copy: its entry then has no `review` key at all.
        copy = self.content / "maths" / "courses" / "a-second-course"
        for path in copy.glob("*.json"):
            if path.stem in ("course", "cheatsheet"):
                continue
            document = json.loads(path.read_text())
            for block in document["blocks"]:
                block.pop("review", None)
            path.write_text(json.dumps(document, ensure_ascii=False))
        self.edit("dependent-columns", lambda d: d["blocks"][1].update(review=True))
        index, published = self.publish_index()
        marked = index[COURSE_ID]["review"]
        self.assertIn({"lesson": "dependent-columns", "step": "dependent-atb"}, marked)
        self.assertEqual(marked[0], {"lesson": "normal-equations-from-your-points", "step": "guess-y-equals-x"})
        self.assertNotIn("review", index["a-second-course"])
        # Lesson order is kept, and course.json stays as written.
        order = [e["id"] for e in index[COURSE_ID]["lessons"]]
        self.assertEqual([m["lesson"] for m in marked], sorted([m["lesson"] for m in marked], key=order.index))
        self.assertNotIn("review", json.loads((published / COURSE_ID / "course.json").read_text()))

    def test_review_must_be_a_boolean_on_a_step(self):
        self.edit("dependent-columns", lambda d: d["blocks"][0].update(review="yes"))
        self.assertFails("is not of type 'boolean'")
        self.edit("dependent-columns", lambda d: d["blocks"][0].update(review=True))
        self.assertEqual(self.errors(), [])

    def test_a_text_screen_cannot_be_marked_for_review(self):
        self.edit("dependent-columns", lambda d: next(b for b in d["blocks"] if b["type"] == "text").update(review=True))
        self.assertFails("dependent-columns.json")

    def test_publish_only_when_valid(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)])
        self.assertEqual(code, 0)
        published = self.public / "content" / "maths" / "courses"
        index = json.loads((published / "index.json").read_text())
        self.assertEqual([c["nodeId"] for c in index["courses"]], ["15Axx"])
        self.assertTrue((published / COURSE_ID / "the-smallest-best-fit.json").exists())

        shutil.rmtree(published)
        self.edit("the-smallest-best-fit", lambda d: d["blocks"][3]["answer"]["fields"][0].update(key="1"))
        with contextlib.redirect_stderr(io.StringIO()):
            code = vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)])
        self.assertEqual(code, 1)
        self.assertFalse(published.exists())

    def test_publish_removes_courses_that_left_the_source(self):
        published = self.public / "content" / "maths" / "courses"
        (published / "15Axx").mkdir(parents=True)
        (published / "15Axx" / "old.json").write_text("{}")
        self.copy_course("a-second-course")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        self.assertFalse((published / "15Axx").exists())
        self.assertTrue((published / "a-second-course" / "course.json").exists())
        self.assertTrue((published / COURSE_ID / "course.json").exists())
        index = json.loads((published / "index.json").read_text())
        self.assertEqual(len(index["courses"]), 2)

    def test_publish_refuses_a_field_that_escapes_public(self):
        with self.assertRaises(ValueError):
            vc.publish({"../x": []}, self.public)


class Quizzes(unittest.TestCase):
    """Choice and order screens: the schema, the rules the schema cannot say, and the index."""

    LESSON = "dependent-columns"

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.content = self.tmp / "content"
        copy_fixture_content(self.content)
        self.public = self.tmp / "public"
        copy_maps(self.public)
        self.course = self.content / "maths" / "courses" / COURSE_ID

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def with_blocks(self, *extra, keep_quizzes=False):
        """The lesson's steps (and text), without any quiz it has, plus `extra`."""
        path = self.course / f"{self.LESSON}.json"
        document = json.loads(path.read_text())
        document["blocks"] = [b for b in document["blocks"] if keep_quizzes or b["type"] in ("step", "text")] + list(extra)
        path.write_text(json.dumps(document, ensure_ascii=False))

    def errors(self):
        report, _ = vc.validate(self.content, self.public, ROOT / "schema")
        return report.errors

    def assertFails(self, needle):
        errors = self.errors()
        # jsonschema words an empty list differently across versions.
        needles = (needle, "should be non-empty") if needle == "is too short" else (needle,)
        self.assertTrue(any(n in e for e in errors for n in needles), f"no error containing {needle!r} in {errors}")

    @staticmethod
    def choice(**change):
        block = {
            "type": "choice",
            "id": "which-is-symmetric",
            "prompt": "Which of these could be $A^\\mathsf{T}A$?",
            "options": [
                {"id": "a", "text": "$\\begin{bmatrix}5&2\\\\2&1\\end{bmatrix}$", "correct": True, "say": "Symmetric, with non-negative diagonal."},
                {"id": "b", "text": "$\\begin{bmatrix}3&6\\\\1&14\\end{bmatrix}$", "correct": False, "say": "6 and 1 are the same dot product."},
                {"id": "c", "text": "$\\begin{bmatrix}3&6\\\\6&-14\\end{bmatrix}$", "correct": False, "say": "A column dotted with itself is not negative."},
            ],
            "next": "Carry on",
        }
        block.update(change)
        return block

    @staticmethod
    def order(**change):
        block = {
            "type": "order",
            "id": "put-in-order",
            "prompt": "Put the lines of the argument in order.",
            "items": [{"id": f"s{i}", "text": f"Line number {i}"} for i in range(1, 6)],
            "next": "Carry on",
        }
        block.update(change)
        return block

    def test_a_good_choice_and_a_good_order_pass(self):
        self.with_blocks(self.choice(), self.order(fixed=["s1"], say={"s3": "Which line needs an earlier one?"}))
        self.assertEqual(self.errors(), [])

    @staticmethod
    def sort(**change):
        block = {
            "type": "sort",
            "id": "odd-or-even",
            "prompt": "Is each number odd or even?",
            "groups": [{"id": "odd", "name": "Odd"}, {"id": "even", "name": "Even"}],
            "items": [{"id": f"n{n}", "text": f"The number {n}", "group": "odd" if n % 2 else "even", "say": "Halve it."} for n in (3, 4, 7)],
            "next": "Carry on",
        }
        block.update(change)
        return block

    def test_sort(self):
        self.with_blocks(self.sort(review=True))
        self.assertEqual(self.errors(), [])
        for change, says in (({"groups": [{"id": "odd", "name": "Odd"}, {"id": "prime", "name": "Prime"}]}, "no such group: ['even']"),
                             ({"groups": [*self.sort()["groups"], {"id": "prime", "name": "Prime"}]}, "nothing belongs in ['prime']"),
                             ({"groups": [{"id": "odd", "name": "Odd"}, {"id": "even", "name": "Odd"}]}, "group names repeat"),
                             ({"items": self.sort()["items"][:2]}, "is too short"),
                             ({"items": [{**i, "say": "<b>x</b>"} for i in self.sort()["items"]]}, "items/0/say")):
            with self.subTest(says):
                self.with_blocks(self.sort(**change))
                self.assertFails(says)

    def on_picture(self, size=40, named=("a", "b", "c"), **more):
        block = self.choice(widget={"name": "drawing", "params": {
            "alt": "Three squares in a row.", "height": 100, "parts": [{"id": p, "name": f"Square {p}", "say": "A square."} for p in "abc"],
            "shapes": [{"kind": "rect", "x": 20 + 100 * i, "y": 20, "w": size, "h": 40, "tone": "blue", "part": p} for i, p in enumerate("abc")], **more}})
        for option, part in zip(block["options"], named):
            option["part"] = part
        return block

    def test_a_choice_answered_on_the_picture(self):
        self.with_blocks(self.on_picture())
        self.assertEqual(self.errors(), [])
        bare = self.on_picture()
        del bare["widget"]
        frames = [{"name": "One", "say": "The first."}, {"name": "Two", "say": "The second."}]
        for block, says in ((self.on_picture(named="ab"), "every option needs a `part` of its own"), (self.on_picture(named="abb"), "every option needs a `part` of its own"),
                            (self.on_picture(named="abd"), "they must be the same"), (self.on_picture(size=10), "too small to tap"),
                            (bare, "need a `drawing`"), (self.on_picture(frames=frames), "need a `drawing` without `frames`")):
            with self.subTest(says):
                self.with_blocks(block)
                self.assertFails(says)

    def test_a_single_answer_choice_has_exactly_one_correct_option(self):
        none = self.choice()
        for option in none["options"]:
            option["correct"] = False
        self.with_blocks(none)
        self.assertFails("exactly one correct option (has 0)")
        two = self.choice()
        two["options"][1]["correct"] = True
        self.with_blocks(two)
        self.assertFails("exactly one correct option (has 2)")

    def test_a_multiple_choice_needs_at_least_one_correct_and_one_wrong(self):
        two = self.choice(multiple=True)
        two["options"][1]["correct"] = True
        self.with_blocks(two)
        self.assertEqual(self.errors(), [])
        none = self.choice(multiple=True)
        for option in none["options"]:
            option["correct"] = False
        self.with_blocks(none)
        self.assertFails("at least one correct option")
        every = self.choice(multiple=True)
        for option in every["options"]:
            option["correct"] = True
        self.with_blocks(every)
        self.assertFails("at least one option must be incorrect")

    def test_option_texts_and_ids_are_distinct(self):
        same = self.choice()
        same["options"][2]["text"] = same["options"][1]["text"]
        self.with_blocks(same)
        self.assertFails("two options have the same text")
        repeated = self.choice()
        repeated["options"][2]["id"] = "b"
        self.with_blocks(repeated)
        self.assertFails("option ids repeat")

    def test_every_option_needs_a_reason(self):
        block = self.choice()
        del block["options"][1]["say"]
        self.with_blocks(block)
        self.assertFails("'say' is a required property")

    def test_two_to_five_options_and_no_stray_keys(self):
        block = self.choice()
        block["options"] = block["options"][:1]
        self.with_blocks(block)
        self.assertFails("options")
        many = self.choice()
        many["options"] += [{"id": f"x{i}", "text": f"Extra {i}", "correct": False, "say": "No."} for i in range(3)]
        self.with_blocks(many)
        self.assertFails("is too long")
        self.with_blocks(self.choice(answer="a"))
        self.assertFails("Additional properties")

    def test_order_fixed_and_say_name_real_lines(self):
        self.with_blocks(self.order(fixed=["s9"]))
        self.assertFails("fixed names 's9'")
        self.with_blocks(self.order(say={"s9": "x"}))
        self.assertFails("say names 's9'")
        self.with_blocks(self.order(fixed=["s1"], say={"s1": "x"}))
        self.assertFails("which is fixed")

    def test_order_needs_three_movable_lines(self):
        items = [{"id": f"s{i}", "text": f"Line number {i}"} for i in range(1, 5)]
        self.with_blocks(self.order(items=items, fixed=["s1", "s4"]))
        self.assertFails("at least three lines must be movable")
        self.with_blocks(self.order(items=items, fixed=["s1"]))
        self.assertEqual(self.errors(), [])

    def test_order_has_three_to_seven_lines_with_distinct_texts(self):
        self.with_blocks(self.order(items=[{"id": "s1", "text": "One"}, {"id": "s2", "text": "Two"}]))
        self.assertFails("items")
        same = self.order()
        same["items"][1]["text"] = same["items"][0]["text"]
        self.with_blocks(same)
        self.assertFails("two lines have the same text")

    def test_a_lesson_needs_a_step(self):
        path = self.course / f"{self.LESSON}.json"
        document = json.loads(path.read_text())
        document["blocks"] = [self.choice(), self.order()]
        path.write_text(json.dumps(document, ensure_ascii=False))
        self.assertFails("needs at least one step")

    def test_half_is_allowed_and_more_is_not(self):
        path = self.course / f"{self.LESSON}.json"
        original = json.loads(path.read_text())
        step = next(b for b in original["blocks"] if b["type"] == "step")
        document = dict(original, blocks=[step, self.choice()])
        path.write_text(json.dumps(document, ensure_ascii=False))
        self.assertEqual(self.errors(), [])
        document["blocks"] = [step, self.choice(), self.order()]
        path.write_text(json.dumps(document, ensure_ascii=False))
        self.assertFails("at most half the screens may be choice, order or sort (2 of 3)")

    def test_block_ids_stay_unique_across_types(self):
        step_id = "dependent-ata"
        self.with_blocks(self.choice(id=step_id))
        self.assertFails("block id repeats")

    def test_markdown_in_every_string_is_checked(self):
        bad_say = self.choice()
        bad_say["options"][1]["say"] = "Try <b>this</b>"
        self.with_blocks(bad_say)
        self.assertFails("options/1/say: raw HTML is not allowed")
        bad_text = self.choice()
        bad_text["options"][0]["text"] = "Costs $5"
        self.with_blocks(bad_text)
        self.assertFails("options/0/text: an unmatched $")
        self.with_blocks(self.order(hint="See [it](lesson:nowhere)"))
        self.assertFails("hint: link 'lesson:nowhere' does not resolve")
        self.with_blocks(self.order(say={"s2": "Try <i>again</i>"}))
        self.assertFails("say/s2: raw HTML is not allowed")
        bad_item = self.order()
        bad_item["items"][3]["text"] = "Costs $5"
        self.with_blocks(bad_item)
        self.assertFails("items/3/text: an unmatched $")

    def test_widgets_on_a_choice_are_checked_like_a_steps(self):
        self.with_blocks(self.choice(widget={"name": "no-such-widget"}))
        self.assertFails("no widget called 'no-such-widget'")

    def test_publish_lists_marked_choice_and_order_blocks_in_the_review_index(self):
        self.with_blocks(self.choice(review=True), self.order(review=True), self.order(id="not-marked"))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        index = json.loads((self.public / "content" / "maths" / "courses" / "index.json").read_text())
        marked = next(c for c in index["courses"] if c["id"] == COURSE_ID)["review"]
        ours = [m["step"] for m in marked if m["lesson"] == self.LESSON]
        # The lesson's own marked steps first, then the quizzes in lesson order; the unmarked one is absent.
        self.assertEqual(ours[-2:], ["which-is-symmetric", "put-in-order"])
        self.assertNotIn("not-marked", ours)

    def test_review_must_be_a_boolean_on_a_quiz(self):
        self.with_blocks(self.choice(review="yes"))
        self.assertFails("is not of type 'boolean'")


class Reading(unittest.TestCase):
    """content/<field>/resources/<node-id>.json: reading links attached to a map node."""

    TODAY = datetime.date(2026, 11, 15)

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.content = self.tmp / "content"
        copy_fixture_content(self.content)
        self.public = self.tmp / "public"
        copy_maps(self.public)
        self.dir = self.content / "maths" / "resources"
        self.file = self.dir / "15Axx.json"

    def edit(self, change, path=None):
        path = path or self.file
        document = json.loads(path.read_text())
        change(document)
        path.write_text(json.dumps(document, ensure_ascii=False))

    def errors(self):
        report = vc.Report()
        vc.validate_resources(self.content, self.public, ROOT / "schema", report, today=self.TODAY)
        return report.errors

    def assertFails(self, needle):
        errors = self.errors()
        # jsonschema words an empty list differently across versions.
        needles = (needle, "should be non-empty") if needle == "is too short" else (needle,)
        self.assertTrue(any(n in e for e in errors for n in needles), f"no error containing {needle!r} in {errors}")

    def first(self, **fields):
        return lambda d: d["resources"][0].update(fields)

    def publish(self):
        with contextlib.redirect_stdout(io.StringIO()):
            return vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)])

    def test_the_real_file_passes_and_keeps_its_fourteen(self):
        self.assertEqual(self.errors(), [])
        document = json.loads(self.file.read_text())
        self.assertEqual(document["nodeId"], "15Axx")
        self.assertEqual(len(document["resources"]), 14)
        self.assertTrue(all(r["url"].startswith("https://") for r in document["resources"]))

    def test_no_resources_folder_is_fine(self):
        shutil.rmtree(self.dir)
        self.assertEqual(self.errors(), [])

    def test_schema_errors_are_reported(self):
        self.edit(lambda d: d["resources"][0].pop("use"))
        self.assertFails("'use' is a required property")
        self.edit(self.first(kind="podcast"))
        self.assertFails("is not one of")
        self.edit(self.first(extra=1))
        self.assertFails("15Axx.json")

    def test_the_file_is_named_after_its_node(self):
        self.file.rename(self.dir / "15Bxx.json")
        self.assertFails("the file must be named after nodeId (15Axx.json)")

    def test_the_node_must_be_in_the_map(self):
        self.edit(lambda d: d.update(nodeId="99Zxx"))
        self.assertFails("nodeId '99Zxx' is not a node")

    def test_ids_must_be_unique(self):
        self.edit(lambda d: d["resources"][1].update(id=d["resources"][0]["id"]))
        self.assertFails("resource id repeats")

    def test_urls_must_be_https(self):
        for bad in ["http://example.org/x", "ftp://example.org/x", "javascript:alert(1)", "https://", "https:// spaced.example", "//example.org/x", "example.org"]:
            with self.subTest(url=bad):
                shutil.copyfile(ROOT / "content" / "maths" / "resources" / "15Axx.json", self.file)
                self.edit(self.first(url=bad))
                self.assertFails("15Axx.json")

    def test_checked_must_be_a_real_date_not_in_the_future(self):
        self.edit(self.first(checked="2026-02-30"))
        self.assertFails("is not a real date")
        self.edit(self.first(checked="15 Nov 2026"))
        self.assertFails("15Axx.json")
        self.edit(self.first(checked="2026-11-16"))
        self.assertFails("is in the future")
        self.edit(self.first(checked="2026-11-15"))
        self.assertEqual(self.errors(), [])

    def test_one_to_thirty_resources(self):
        self.edit(lambda d: d.update(resources=[]))
        self.assertFails("is too short")
        one = json.loads((ROOT / "content" / "maths" / "resources" / "15Axx.json").read_text())["resources"][0]
        self.edit(lambda d: d.update(resources=[{**one, "id": f"r-{i}"} for i in range(31)]))
        self.assertFails("is too long")
        self.edit(lambda d: d.update(resources=[{**one, "id": f"r-{i}"} for i in range(30)]))
        self.assertEqual(self.errors(), [])

    def test_text_limits_and_topics(self):
        self.edit(self.first(about="a" * 301))
        self.assertFails("is too long")
        self.edit(self.first(about="Fine.", use="u" * 301))
        self.assertFails("is too long")
        self.edit(self.first(use="Fine, fine.", topics=["a topic"] * 2))
        self.assertFails("non-unique")
        self.edit(self.first(topics=["t1", "t2", "t3", "t4", "t5", "t6", "t7"]))
        self.assertFails("is too long")
        self.edit(self.first(topics=[]))
        self.assertFails("is too short")

    def test_it_never_goes_to_the_network(self):
        def refuse(*args, **kwargs):
            raise AssertionError("the validator opened a connection")

        with mock.patch.object(socket.socket, "connect", refuse), mock.patch.object(socket, "create_connection", refuse), mock.patch.object(socket, "getaddrinfo", refuse):
            self.assertEqual(self.errors(), [])
            self.assertEqual(self.publish(), 0)

    def test_publish_copies_the_files_and_counts_them(self):
        self.assertEqual(self.publish(), 0)
        published = self.public / "content" / "maths" / "resources"
        self.assertEqual((published / "15Axx.json").read_bytes(), self.file.read_bytes())
        self.assertEqual(json.loads((published / "index.json").read_text()), {"format": 1, "nodes": {"15Axx": 14}})

    def test_publish_removes_a_resources_file_that_left_the_source(self):
        published = self.public / "content" / "maths" / "resources"
        published.mkdir(parents=True)
        (published / "old-node.json").write_text("{}")
        self.assertEqual(self.publish(), 0)
        self.assertFalse((published / "old-node.json").exists())
        self.assertTrue((published / "15Axx.json").exists())
        # With no source at all the index is empty, not left over.
        shutil.rmtree(self.dir)
        self.assertEqual(self.publish(), 0)
        self.assertEqual(json.loads((published / "index.json").read_text()), {"format": 1, "nodes": {}})
        self.assertFalse((published / "15Axx.json").exists())

    def test_nothing_is_published_when_a_reading_file_is_wrong(self):
        self.edit(self.first(url="http://example.org"))
        with contextlib.redirect_stderr(io.StringIO()):
            code = vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)])
        self.assertEqual(code, 1)
        self.assertFalse((self.public / "content" / "maths" / "courses").exists())
        self.assertFalse((self.public / "content" / "maths" / "resources").exists())

    def test_publish_refuses_a_field_that_escapes_public(self):
        with self.assertRaises(ValueError):
            vc.publish_resources({}, self.public, ["../x"])


class Subjects(unittest.TestCase):
    """schema/subjects.json: more than one map, each with its own courses."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.content = self.tmp / "content"
        self.public = self.tmp / "public"
        copy_maps(self.public)
        self.map = self.public / "content" / "everything-else" / "map.json"

    def problems(self):
        report = vc.Report()
        vc.check_maps(self.public, vc.load_subjects(ROOT / "schema"), report)
        return "\n".join(report.errors)

    def change_map(self, change):
        document = json.loads(self.map.read_text())
        change(document)
        self.map.write_text(json.dumps(document))

    def add_course(self, field, node):
        target = self.content / field / "courses" / COURSE_ID
        shutil.copytree(COURSE, target)
        course = json.loads((target / "course.json").read_text())
        course["nodeId"] = node
        course.pop("tunnels", None)
        (target / "course.json").write_text(json.dumps(course))

    def test_the_maps_as_shipped(self):
        self.assertEqual(self.problems(), "")

    def test_a_node_id_on_two_maps(self):
        self.change_map(lambda d: d["root"]["children"][0].update(id="analysis"))
        self.assertIn("node id 'analysis' is used twice (also on the maths map)", self.problems())

    def test_wrong_totals_wrong_id_and_no_map(self):
        self.change_map(lambda d: (d["totals"].update(topics=1), d.update(id="other")))
        self.assertIn("totals say", self.problems())
        self.assertIn("id 'other' differs from its folder", self.problems())
        self.map.unlink()
        self.assertIn("there is no map for 'everything-else'", self.problems())

    def test_a_course_goes_with_its_own_map(self):
        self.add_course("everything-else", "15Axx")
        report, _ = vc.validate(self.content, self.public, ROOT / "schema")
        self.assertIn("'15Axx' is not a node of the everything-else map", "\n".join(report.errors))

    def test_a_folder_that_is_no_subject(self):
        self.add_course("cookery", "15Axx")
        report, _ = vc.validate(self.content, self.public, ROOT / "schema")
        self.assertIn("'cookery' is not a subject", "\n".join(report.errors))

    def test_publishing_gives_every_subject_an_index(self):
        shutil.copytree(CPU_COURSE, self.content / "everything-else" / "courses" / CPU_COURSE.name)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(vc.main(["--publish", "--content", str(self.content), "--public", str(self.public)]), 0)
        ids = {}
        for field in ("maths", "everything-else"):
            index = json.loads((self.public / "content" / field / "courses" / "index.json").read_text())
            ids[field] = [c["id"] for c in index["courses"]]
            self.assertTrue((self.public / "content" / field / "resources" / "index.json").exists())
        self.assertEqual(ids, {"maths": [], "everything-else": [CPU_COURSE.name]})
        self.assertTrue(index["courses"][0]["facts"])
        self.assertTrue((self.public / "content/everything-else/courses" / CPU_COURSE.name / "facts.json").exists())


class ChangedCopies(unittest.TestCase):
    """local-content/ holds his changed copy of a course that is in git."""

    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.content, self.public = self.root / "content", self.root / "public"
        copy_fixture_content(self.content)
        copy_maps(self.public)
        self.copy = self.root / "local-content" / "maths" / "courses" / COURSE_ID
        shutil.copytree(self.content / "maths" / "courses" / COURSE_ID, self.copy)

    def retitle(self, title):
        course = json.loads((self.copy / "course.json").read_text())
        course["title"] = title
        (self.copy / "course.json").write_text(json.dumps(course))

    def publish(self, *more):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            code = vc.main(["--publish", "--content", str(self.content), "--public", str(self.public), "--schema", str(ROOT / "schema"), *more])
        index = self.public / "content" / "maths" / "courses" / "index.json"
        return code, [c["title"] for c in json.loads(index.read_text())["courses"]] if index.exists() else None, out.getvalue()

    def test_the_copy_is_published_in_place_of_the_repos_own(self):
        self.retitle("My own version")
        shutil.copytree(self.copy, self.copy.parent / "gone-from-the-repo")
        self.assertEqual(self.publish()[:2], (0, ["My own version"]))

    def test_a_copy_that_does_not_pass_is_left_out_unless_it_is_being_edited(self):
        self.retitle("x")
        code, _, said = self.publish("--editing", COURSE_ID)
        self.assertEqual(code, 1)
        self.assertIn(f"local-content/maths/courses/{COURSE_ID}/course.json", said)
        code, titles, said = self.publish()
        self.assertEqual(code, 0)
        self.assertEqual(titles, [json.loads((COURSE / "course.json").read_text())["title"]])
        self.assertIn("Using the repo's own version", said)


class Facts(unittest.TestCase):
    """Courses in a subject with `facts: true`: the public CPU course, and broken copies of it."""

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp)
        self.content = self.tmp / "content"
        self.public = self.tmp / "public"
        copy_maps(self.public)
        self.course = self.content / "everything-else" / "courses" / CPU_COURSE.name
        shutil.copytree(CPU_COURSE, self.course)

    def errors(self):
        report, _ = vc.validate(self.content, self.public, ROOT / "schema")
        return "\n".join(report.errors)

    def edit(self, name, change):
        path = self.course / f"{name}.json"
        document = json.loads(path.read_text())
        change(document)
        path.write_text(json.dumps(document))

    def test_the_course_passes_with_a_lesson_that_is_mostly_quizzes(self):
        self.assertEqual(self.errors(), "")

    def test_facts_are_required_here_and_optional_in_maths(self):
        (self.course / "facts.json").unlink()
        self.assertIn("has no facts.json", self.errors())
        shutil.rmtree(self.course)
        copy = self.content / "maths" / "courses" / COURSE_ID
        shutil.copytree(COURSE, copy)
        self.assertEqual(self.errors(), "")

    def test_problems_in_the_list_are_named(self):
        def fact(**change):
            return lambda d: d["facts"][0].update(change)

        def source(**change):
            return lambda d: d["sources"][0].update(change)

        cases = [
            (lambda d: d["facts"].append(dict(d["facts"][0])), "fact id repeats"),
            (lambda d: d["sources"].append(dict(d["sources"][0])), "source id repeats"),
            (fact(sources=["nowhere"]), "names the source 'nowhere'"),
            (lambda d: d["sources"].append({**d["sources"][0], "id": "spare"}), "'spare': no fact uses it"),
            (source(url="http://example.org/"), "sources/0/url"),
            (source(checked="2026-02-30"), "checked '2026-02-30' is not a real date"),
            (source(checked="2999-01-01"), "checked 2999-01-01 is in the future"),
            (fact(asOf="2999"), "asOf 2999 is in the future"),
            (fact(asOf="2020-13"), "asOf '2020-13' is not a real date"),
            (fact(claim="The newest chips hold a program's instructions."), "says 'newest', so it goes out of date"),
            (fact(used=[{"lesson": "nowhere", "screens": ["x"]}]), "'nowhere', which is not a lesson"),
            (fact(used=[{"lesson": "caches", "screens": ["x"]}]), "the screen 'x', which 'caches' does not have"),
        ]
        original = (self.course / "facts.json").read_text()
        for change, needle in cases:
            (self.course / "facts.json").write_text(original)
            self.edit("facts", change)
            with self.subTest(needle=needle):
                self.assertIn(needle, self.errors())

    def test_a_chat_or_a_private_page_is_no_source(self):
        for url in ("https://claude.ai/share/x", "https://chatgpt.com/share/x", "https://box.tail1.ts.net/x", "https://192.168.0.9/x", "https://[fd00::1]/x", "https://localhost/x"):
            self.assertFalse(vc.public_page(url), url)
        for url in ("https://diveintosystems.org/", "https://notclaude.ai.example.org/x"):
            self.assertTrue(vc.public_page(url), url)
        self.edit("facts", lambda d: d["sources"][0].update(url="https://claude.ai/share/x"))
        self.assertIn("is not a published page", self.errors())

    def test_a_screen_with_no_fact(self):
        def drop(document):
            for fact in document["facts"]:
                for use in fact["used"]:
                    use["screens"] = [s for s in use["screens"] if s != "the-limit"]
                fact["used"] = [use for use in fact["used"] if use["screens"]]
            document["facts"] = [fact for fact in document["facts"] if fact["used"]]
        self.edit("facts", drop)
        self.assertIn("more-cores.json, screen 'the-limit': rests on no listed fact", self.errors())

    def test_wording_about_now_needs_a_dated_fact(self):
        # Inside a widget too. The cache screen has facts dated 2020; the first screen of all has none.
        self.edit("caches", lambda d: d["blocks"][1].update(body="Caches today are large."))
        self.assertEqual(self.errors(), "")
        self.edit("one-instruction-at-a-time", lambda d: d["blocks"][0]["widget"]["params"]["parts"][0].update(say="Today it is 64 bits."))
        self.assertIn("screen 'the-parts': says 'Today', but no fact with a date", self.errors())

    def test_a_short_lesson_that_ends_on_work(self):
        self.edit("caches", lambda d: d["blocks"].append({"type": "text", "id": "bye", "body": "Bye.", "next": "The end"}))
        self.assertIn("6 screens; a lesson in this subject has at most 5", self.errors())
        self.assertIn("the last screen must be something to work out", self.errors())

    def test_a_lesson_called_facts(self):
        self.edit("course", lambda d: d["lessons"][0].update(id="facts"))
        self.assertIn("a lesson cannot be called 'facts'", self.errors())


class BoxDiagrams(unittest.TestCase):
    """The box-diagram widget's params: what the validator checks beyond the schema."""

    def setUp(self):
        self.diagrams = json.loads((ROOT / "tools/tests/fixtures/box-diagrams.json").read_text())
        self.cpu = self.diagrams["cpu"]
        self.widgets = vc.validators(ROOT / "schema")[-1]

    def errors(self, params):
        report = vc.Report()
        vc.check_widget({"name": "box-diagram", "params": params}, "here", self.widgets, report)
        return "\n".join(report.errors)

    def test_the_examples_pass(self):
        self.assertEqual(self.errors(self.cpu), "")
        self.assertEqual(self.errors(self.diagrams["wafer"]), "")

    def test_the_geometry_is_the_apps(self):
        source = (ROOT / "src/widgets/box-diagram-math.ts").read_text()
        for name in ("BOX_W", "BOX_H", "GAP_X", "GAP_Y", "WORD", "LINES"):
            self.assertRegex(source, rf"const {name} = {getattr(vc, name)}\n")

    def test_problems_are_named(self):
        parts, arrows, steps = self.cpu["parts"], self.cpu["arrows"], self.cpu["steps"]
        cases = [
            (lambda: parts[1].update(id="counter"), "part id 'counter' repeats"),
            (lambda: parts[1].update(col=1), "in a cell that is taken (column 1, row 1)"),
            (lambda: parts[1].update(name="Semiconductors"), "does not fit its box"),
            (lambda: parts[1].update(name="Aaaaaaaa bbbbbbb ccccccc ddd"), None),
            (lambda: parts[1].update(name="Aaaaaaaa bbbbbbb ccccccc ddddd"), "does not fit its box"),
            (lambda: parts[1].update(col=4), "params"),
            (lambda: arrows[0].update(to="cache"), "names 'cache', which is not a part"),
            (lambda: arrows[0].update(to="counter"), "goes nowhere"),
            (lambda: arrows.append(dict(arrows[0])), "repeats"),
            (lambda: arrows.append({"from": "counter", "to": "alu"}), "counter -> alu runs through 'control'"),
            (lambda: steps[1].update(part="cache"), "steps/1 names 'cache'"),
            (lambda: steps.pop(1), "steps/1 goes from 'counter' to 'instruction', but no arrow does"),
        ]
        for change, needle in cases:
            self.setUp()
            parts, arrows, steps = self.cpu["parts"], self.cpu["arrows"], self.cpu["steps"]
            change()
            with self.subTest(needle=needle):
                if needle is None:
                    self.assertEqual(self.errors(self.cpu), "")
                else:
                    self.assertIn(needle, self.errors(self.cpu))


class Chances(unittest.TestCase):
    def test_the_examples_pass_and_what_is_no_chance_is_refused(self):
        fixture = json.loads((ROOT / "tools/tests/fixtures/chances.json").read_text())
        widgets = vc.validators(ROOT / "schema")[-1]

        def errors(name, **changes):
            report = vc.Report()
            vc.check_widget({"name": "chance", "params": {**fixture[name], **changes}}, "here", widgets, report)
            return "\n".join(report.errors)

        for name in fixture:
            self.assertEqual(errors(name), "")
        self.assertIn("same name", errors("two-carriers", outcomes=[{"name": "a", "weight": 1}, {"name": "a", "weight": 2}]))
        self.assertIn("none below 0", errors("two-carriers", outcomes=[{"name": "a", "weight": -1}, {"name": "b", "weight": 2}]))
        self.assertEqual(errors("next-token", outcomes=[{"name": "a", "weight": -1}, {"name": "b", "weight": 2}]), "")
        self.assertIn("start must lie", errors("next-token", temperature={"min": 1, "max": 2, "start": 3}))


class NotesToHear(unittest.TestCase):
    def test_the_examples_pass_and_what_could_not_be_heard_is_refused(self):
        fixture = json.loads((ROOT / "tools/tests/fixtures/notes.json").read_text())
        widgets = vc.validators(ROOT / "schema")[-1]

        def errors(name, **changes):
            report = vc.Report()
            vc.check_widget({"name": "notes", "params": {**fixture[name], **changes}}, "here", widgets, report)
            return "\n".join(report.errors)

        for name in fixture:
            self.assertEqual(errors(name), "")
        beats, slider = fixture["beats"], fixture["beats"]["slider"]
        for name, changes, says in (
                ("beats", {"notes": [beats["notes"][0]] * 2}, "same id"), ("beats", {"slider": {**slider, "note": "x"}}, "no such note: 'x'"),
                ("beats", {"slider": {**slider, "max": 442}}, "must lie from min to max"), ("beats", {"slider": {**slider, "step": 4}}, "cannot stand on it"),
                ("beats", {"slider": {**slider, "min": 120}}, "hardly gives a pure tone"), ("beats", {"pureSwitch": True}, "pure already"),
                ("beats", {"play": [{"name": "Both", "notes": ["fixed", "y"]}]}, "no such note: ['y']"),
                ("beats", {"play": [{"name": "Both", "notes": ["fixed", "fixed"]}]}, "sounds like once"),
                ("beats", {"play": [{"name": "Both", "notes": ["fixed", "moving"], "seconds": 1}]}, "is for notes `inTurn`"),
                ("beats", {"notes": [beats["notes"][0], {**beats["notes"][1], "noKey": True}]}, "the slider does not move: ['moving']"),
                ("by-ear", {"notes": [{**n, "noKey": True} for n in fixture["by-ear"]["notes"]]}, "at least one key"),
                ("fifth-or-semitone", {"wave": 5}, "draw at least 10")):
            self.assertIn(says, errors(name, **changes))

        # The same notes under a picture are checked the same way.
        def under(picture, sound):
            report = vc.Report()
            vc.check_widget({**picture, "sound": sound}, "here", widgets, report)
            return "\n".join(report.errors)

        chance = {"name": "chance", "params": json.loads((ROOT / "tools/tests/fixtures/chances.json").read_text())["two-carriers"]}
        self.assertEqual(under(chance, beats), "")
        self.assertIn("here sound (notes params): wave", under(chance, {**beats, "wave": 2}))
        self.assertIn("leave `sound` out", under({"name": "notes", "params": beats}, beats))


class LogicCircuits(unittest.TestCase):
    def test_the_examples_pass_and_a_circuit_that_misleads_is_refused(self):
        fixture = json.loads((ROOT / "tools/tests/fixtures/logic.json").read_text())
        widgets = vc.validators(ROOT / "schema")[-1]

        def errors(name, **changes):
            report = vc.Report()
            vc.check_widget({"name": "logic", "params": {**fixture[name], **changes}}, "here", widgets, report)
            return "\n".join(report.errors)

        for name in fixture:
            self.assertEqual(errors(name), "")
        half, latch = fixture["half-adder"], fixture["latch"]
        s, c = half["gates"]
        for name, changes, says in (
                ("half-adder", {"gates": [s, {**c, "in": ["a", "z"]}]}, "no such input or gate: ['z']"),
                ("half-adder", {"gates": [s, {**c, "in": ["a"]}]}, "a and takes 2 or 3 inputs, not 1"),
                ("half-adder", {"gates": [s, {**c, "row": 1.5}]}, "s and c overlap"), ("half-adder", {"rows": 2}, "off the grid"),
                ("half-adder", {"lamps": half["lamps"][:1]}, "nothing uses ['c']"),
                ("half-adder", {"gates": [s, {**c, "in": ["a", "a"], "kind": "xor"}]}, "lamp Carry never changes"),
                ("latch", {"table": True}, "a circuit that remembers"),
                ("half-adder", {"gates": [{**s, "kind": "nand", "in": ["a", "s"]}, c]}, "never settles"),
                ("xor-from-nands", {"lamps": [{"name": "Out", "col": 5, "row": 2, "from": "o"}, {"name": "T", "col": 5, "row": 1, "from": "m"}]}, "runs over")):
            self.assertIn(says, errors(name, **changes), (name, changes))
        self.assertEqual(vc.logic_tick(latch["gates"], {"s": True, "r": True, "q": True, "n": False}), {"s": True, "r": True, "q": True, "n": False})
        self.assertEqual(vc.logic_settle(latch["gates"], {"s": True, "r": True}, {"q": True, "n": False}), {"s": True, "r": True, "q": True, "n": False})


class Trusses(unittest.TestCase):
    def test_the_examples_stand_and_what_would_fold_is_refused(self):
        fixture = json.loads((ROOT / "tools/tests/fixtures/trusses.json").read_text())
        widgets = vc.validators(ROOT / "schema")[-1]

        def errors(name, **changes):
            report = vc.Report()
            vc.check_widget({"name": "truss", "params": {**fixture[name], **changes}}, "here", widgets, report)
            return "\n".join(report.errors)

        for name in fixture:
            self.assertEqual(errors(name), "")
        tri, war = fixture["triangle"], fixture["warren"]
        # The right number of bars, but one panel has two and another none.
        square = {"joints": [{"id": i, "at": at} for i, at in (("A", [40, 120]), ("B", [100, 120]), ("C", [160, 120]), ("D", [40, 60]), ("E", [100, 60]), ("F", [160, 60]))],
                  "bars": [["A", "B"], ["B", "C"], ["D", "E"], ["E", "F"], ["A", "D"], ["B", "E"], ["C", "F"], ["A", "E"], ["D", "B"]], "pin": "A", "roller": "C",
                  "load": {"size": 1, "unit": "kN", "at": "B", "joints": ["B"]}}
        for name, changes, says in (("triangle", {"bars": [*tri["bars"][:2], ["C", "X"]]}, "no such joint: ['X']"), ("warren", {"bars": war["bars"][:-1]}, "it would fold"),
                                    ("warren", {"bars": [*war["bars"], ["A", "G"]]}, "by balance alone"), ("warren", square, "would fold or slide"),
                                    ("triangle", {"load": {**tri["load"], "joints": ["C", "A"]}}, "straight into its support"), ("triangle", {"height": 170}, "too near the edge"),
                                    ("triangle", {"roller": "A"}, "two different joints"), ("triangle", {"load": {**tri["load"], "joints": ["A"]}}, "must be one of")):
            self.assertIn(says, errors(name, **changes))


class Networks(unittest.TestCase):
    def test_the_examples_pass_and_what_would_mislead_is_refused(self):
        fixture = json.loads((ROOT / "tools/tests/fixtures/networks.json").read_text())
        widgets = vc.validators(ROOT / "schema")[-1]

        def errors(name, **changes):
            report = vc.Report()
            vc.check_widget({"name": "network", "params": {**fixture[name], **changes}}, "here", widgets, report)
            return "\n".join(report.errors)

        for name in fixture:
            self.assertEqual(errors(name), "")
        places, links = fixture["roads"]["places"], fixture["roads"]["links"]
        moved = lambda at: [*places[:3], {**places[3], "at": at}]  # noqa: E731
        for changes, says in (({"to": "x"}, "no such place: ['x']"), ({"to": "p"}, "two different places"), ({"links": [*links, {"from": "c", "to": "h", "cost": 2}]}, "same places"),
                              ({"links": [*links[:4], {"from": "h", "to": "m"}]}, "on every link or on none"), ({"places": moved([310, 85])}, "leaves the picture"),
                              ({"places": moved([160, 40])}, "closer than 8"), ({"links": [links[0], links[2]]}, "nothing leads to ['c']"),
                              ({"places": moved([260, 25]), "links": [*links, {"from": "p", "to": "c", "cost": 1}], "height": 170}, "")):
            with self.subTest(says):
                self.assertIn(says, errors("roads", **changes))
        self.assertIn("runs behind 'h'", errors("roads", places=[{**places[0], "at": [40, 25]}, *moved([275, 25])[1:]], links=[*links, {"from": "p", "to": "c", "cost": 1}]))


class Graphs(unittest.TestCase):
    """The graph widget: its formulas mean the same here as in the app, and what would not show is refused."""

    def setUp(self):
        self.fixture = json.loads((ROOT / "tools/tests/fixtures/graphs.json").read_text())
        self.widgets = vc.validators(ROOT / "schema")[-1]

    def errors(self, name="cooling", **changes):
        report = vc.Report()
        vc.check_widget({"name": "graph", "params": {**self.fixture["graphs"][name], **changes}}, "here", self.widgets, report)
        return "\n".join(report.errors)

    def test_the_examples_pass(self):
        for name in self.fixture["graphs"]:
            with self.subTest(name=name):
                self.assertEqual(self.errors(name), "")

    def test_the_formulas_are_the_apps(self):
        for text, env, value in self.fixture["formulas"]:
            with self.subTest(text=text):
                if value is None:
                    self.assertRaises(ValueError, vc.graph_formula, text, list(env))
                else:
                    self.assertAlmostEqual(vc.graph_formula(text, list(env))(env), value)

    def test_what_would_not_show(self):
        curve = {"name": "a", "tone": "red"}
        room = self.fixture["graphs"]["cooling"]["sliders"][0]
        for said, changes in (
            ("means nothing", {"curves": [{**curve, "y": "r + q"}]}),
            ("less than half", {"curves": [{**curve, "y": "r + 200"}]}),
            ("next to nothing of it is inside the axes when r = 35", {"curves": [{**curve, "y": "r*r/10"}]}),
            ("no formula uses it", {"curves": [{**curve, "y": "x"}]}),
            ("must go up", {"curves": [{**curve, "points": [[5, 1], [4, 2]]}]}),
            ("outside the axes", {"curves": [{**curve, "points": [[5, 1], [90, 2]]}]}),
            ("min must be below max", {"y": {"label": "t", "min": 5, "max": 5}}),
            ("start must lie", {"sliders": [{**room, "start": 50}]}),
            ("leave yUnit", {"y": {"label": "t", "min": 0, "max": 100, "powers": "A"}}),
            ("2 to 40 apart", {"y": {"label": "t", "min": 0, "max": 100, "powers": "A"}}),
            ("has no value", {"readouts": [{"label": "bad", "value": "1/(r - 5)"}]}),
            ("does not fit", {"marks": [{"text": "far too far right", "at": [59, 50]}]}),
            ("overlaps", {"marks": [{"text": "one word", "at": [30, 50]}, {"text": "and two", "at": [31, 50]}]}),
            ("valid under each", {"curves": [{**curve, "y": "r", "points": [[0, 1], [4, 2]]}]}),
        ):
            with self.subTest(said=said):
                self.assertIn(said, self.errors(**changes))


class CoresWidget(unittest.TestCase):
    """The cores widget: every order he can choose is run here, so a wrong count of endings never reaches him."""

    def setUp(self):
        self.widgets = vc.validators(ROOT / "schema")[-1]
        self.fixture = json.loads((ROOT / "tools/tests/fixtures/cores.json").read_text())

    def errors(self, name, **changes):
        report = vc.Report()
        vc.check_widget({"name": "cores", "params": {**self.fixture[name], **changes}}, "here", self.widgets, report)
        return " | ".join(map(str, report.errors))

    def test_examples_pass(self):
        for name in self.fixture:
            with self.subTest(name=name):
                self.assertEqual(self.errors(name), "")

    def test_every_ending_is_found(self):
        self.assertEqual(vc.cores_endings(self.fixture["counter"]), {(1,), (2,)})
        self.assertEqual(vc.cores_endings(self.fixture["store-buffers"]), {(0, 0), (0, 1), (1, 0), (1, 1)})
        self.assertEqual(vc.cores_endings({**self.fixture["store-buffers"], "buffers": False}), {(0, 1), (1, 0), (1, 1)})

    def test_what_would_not_work(self):
        core = lambda *code: {"name": "Core 9", "code": list(code)}
        two = self.fixture["counter"]["cores"]
        for said, changes in (
            ("there are 2, not 3: x = 1; x = 2", {"endings": 3}),
            ("no cell 'z'", {"cores": [core({"load": "z", "to": "a"})]}),
            ("means nothing", {"cores": [core({"store": "x", "from": "a"})]}),
            ("past the end", {"cores": [core({"load": "x", "to": "a"}, {"goto": 4, "if": "a"})]}),
            ("no order of steps", {"cores": [core({"load": "x", "to": "a"}, {"goto": 1})]}),
            ("different states", {"cores": [core({"add": "x", "by": "1", "to": "a"}, {"goto": 1})]}),
            ("need different names", {"cores": [core({"load": "x", "to": "x"})]}),
            ("exactly one core", {"cores": two, "watch": ["a"]}),
            ("too long", {"cores": [*two, core({"swap": "x", "with": "1 + 2 + 3", "to": "abcde"})]}),
            ("no program uses", {"memory": [{"name": "x", "value": 0}, {"name": "y", "value": 0}]}),
        ):
            with self.subTest(said=said):
                self.assertIn(said, self.errors("counter", **changes))


class LookupWidget(unittest.TestCase):
    """The lookup widget: its misses and wrong guesses are counted here as the app counts them."""

    def setUp(self):
        self.widgets = vc.validators(ROOT / "schema")[-1]
        self.fixture = json.loads((ROOT / "tools/tests/fixtures/lookup.json").read_text())

    def errors(self, name, **changes):
        report = vc.Report()
        vc.check_widget({"name": "lookup", "params": {**self.fixture[name], **changes}}, "here", self.widgets, report)
        return " | ".join(map(str, report.errors))

    def test_examples_pass(self):
        for name in self.fixture:
            with self.subTest(name=name):
                self.assertEqual(self.errors(name), "")

    def test_what_would_not_work(self):
        for name, said, changes in (
            ("conflict", "count is 6, not 5", {"tables": [{"name": "x", "sets": 4, "ways": 1, "count": 5}]}),
            ("conflict", "'AT' is not a number", {"run": "0 AT"}),
            ("conflict", "give ways", {"tables": [{"name": "x", "sets": 4}]}),
            ("conflict", "at most 16 fit", {"tables": [{"name": "x", "sets": 8, "ways": 4}]}),
            ("conflict", "means nothing", {"tables": [{"name": "x", "ways": 1, "bits": 2}]}),
            ("conflict", "same name", {"tables": [{"name": "x", "ways": 1}, {"name": "x", "ways": 2}]}),
            ("conflict", "at most 24", {"run": " ".join("1" * 25)}),
            ("loop", "'3' is not a branch", {"run": "AT 3"}),
            ("loop", "list each branch", {"run": "AT BT"}),
            ("loop", "does not fit in 1 bits", {"tables": [{"name": "x", "entries": 1, "bits": 1, "start": 2}]}),
            ("loop", "means nothing", {"item": "page"}),
        ):
            with self.subTest(said=said):
                self.assertIn(said, self.errors(name, **changes))


class Drawings(unittest.TestCase):
    """The drawing widget: the writer cannot see it, so the validator must."""

    def setUp(self):
        self.drawings = json.loads((ROOT / "tools/tests/fixtures/drawings.json").read_text())
        self.widgets = vc.validators(ROOT / "schema")[-1]

    def errors(self, params):
        report = vc.Report()
        vc.check_widget({"name": "drawing", "params": params}, "here", self.widgets, report)
        return "\n".join(report.errors)

    def test_the_examples_pass(self):
        for name, params in self.drawings.items():
            with self.subTest(name=name):
                self.assertEqual(self.errors(params), "")

    def test_the_geometry_is_the_apps(self):
        source = (ROOT / "src/widgets/drawing-math.ts").read_text()
        for name, value in (("WIDTH", vc.DRAW_WIDTH), ("CHAR", vc.CHAR), ("LINE", vc.LINE), ("SLANT", vc.SLANT)):
            self.assertRegex(source, rf"const {name} = {value}\n")

    def test_a_slider_is_looked_at_all_along(self):
        sea = self.drawings["seafloor"]
        def changed(i, **shape):
            return self.errors({**sea, "shapes": [{**s, **shape} if k == i else s for k, s in enumerate(sea["shapes"])]})
        half = vc.moved({"x": 0, "points": [[0, 0], [10, 0]], "stops": [{"x": 4}, {"x": 8, "points": [[0, 20], [10, 20]]}]}, 0.75)
        self.assertEqual((half["x"], half["points"]), (6, [[0, 10], [10, 10]]))
        self.assertIn("with the slider at 100%: shapes/5 (rect) leaves the picture", changed(5, stops=[{"x": 315}]))
        self.assertIn("gives 'cx', which it does not have", changed(5, stops=[{"cx": 15}]))
        self.assertIn("cannot be seen at any place", changed(4, x=153, w=10, stops=[{"x": 154}]) + self.errors(
            {**sea, "shapes": [{"kind": "rect", "x": 10, "y": 100, "w": 9, "h": 9, "tone": "red"}, *sea["shapes"]]}))
        self.assertIn("no `slide`", self.errors({k: v for k, v in sea.items() if k != "slide"}))
        self.assertIn("not both", self.errors({**sea, "frames": [{"name": "Then", "say": "Long ago."}, {"name": "Now", "say": "Today it is."}]}))
        self.assertIn("moves nothing", self.errors({**sea, "shapes": sea["shapes"][:4], "labels": []}))
        line = {"kind": "line", "points": [[10, 60], [20, 60]], "stops": [{"points": [[1, 2], [3, 4], [5, 6]]}]}
        self.assertIn("every stop must give 2 points", self.errors({**sea, "shapes": [*sea["shapes"], line]}))

    def test_traces_run_the_slider_s_whole_way_inside_their_strip(self):
        throw = self.drawings["throw"]
        strip = throw["traces"][1]
        def changed(points, **more):
            return self.errors({**throw, "traces": [{**strip, **more, "curves": [{**strip["curves"][0], "points": points}]}]})
        self.assertEqual(changed([[0, 20], [4, -20]]), "")
        self.assertIn("must run from 0 to 4", changed([[0, 20], [3, -10]]))
        self.assertIn("one way along the slider", changed([[0, 20], [3, 1], [2, 0], [4, -20]]))
        self.assertIn("leaves its strip at 4", changed([[0, 20], [4, -30]]))
        self.assertIn("min must be below max", changed([[0, 20], [4, -20]], min=30))
        self.assertIn("two curves have this name", self.errors({**throw, "traces": [strip, {**strip, "name": "again"}]}))
        still = {k: v for k, v in throw.items() if k != "slide"}
        self.assertIn("give the drawing a `slide`", self.errors({**still, "shapes": still["shapes"][:2]}))

    def test_a_block_and_a_curve_are_where_the_app_draws_them(self):
        front, top, side = vc.shape_outlines({"kind": "block", "x": 10, "y": 50, "w": 20, "h": 30, "d": 10, "z": 4, "tone": "red"})
        self.assertEqual((front[0], top[2], side[2]), ((12, 48), (37, 43), (37, 73)))
        curve = vc.smooth([(0, 0), (10, 10), (20, 0)], False)
        self.assertEqual((curve[0], curve[8], curve[-1]), ((0, 0), (10, 10), (20, 0)))

    def test_problems_are_named(self):
        cases = [
            (lambda d: d["shapes"][0].update(w=310), "shapes/0 (rect) leaves the picture"),
            (lambda d: d["shapes"][0].update(depth=3), "params"),
            (lambda d: d["shapes"][1].update(tone="gold"), "params"),
            (lambda d: d["shapes"].append(d["shapes"].pop(0)), "shapes/0 (rect) cannot be seen"),
            (lambda d: d["shapes"][4].update(part="lid"), "names the part 'lid'"),
            (lambda d: d["parts"].append({"id": "lid", "name": "Lid", "say": "A lid."}), "no shape or label belongs to the part 'lid'"),
            (lambda d: d["shapes"][5].update({"in": [3]}), "is in frame 3, which does not exist"),
            (lambda d: [t.pop("in", None) for t in d["shapes"] + d["labels"]], "show the same picture"),
            (lambda d: d["labels"][0].update(at=[5, 80]), "label 'Gate' leaves the picture"),
            (lambda d: d["labels"][0].update(at=[110, 80]), "label 'Gate' lies across an edge of shapes/4 (rect)"),
            (lambda d: d["labels"][1].update(at=[75, 133]) or d["labels"][2].update(at=[78, 135]), "label 'Drain' and label 'Source' overlap"),
            (lambda d: d["labels"][4].update(to=[60, 100]), "label 'Gate oxide' points at (60, 100), where nothing is drawn"),
            (lambda d: d["labels"][4].update(to=[60, 120]), "for the part 'oxide', but it points at shapes/1 (rect)"),
            (lambda d: d["labels"][0].update(at=[160, 185]) or d["labels"].pop(3), "for the part 'gate', but it sits on shapes/0 (rect)"),
            (lambda d: d["shapes"][6].update(points=[[60, 130], [220, 130]]), "shapes/6 (line) runs through label 'Source'"),
        ]
        for change, needle in cases:
            self.setUp()
            drawing = self.drawings["transistor"]
            change(drawing)
            with self.subTest(needle=needle):
                self.assertIn(needle, self.errors(drawing))


if __name__ == "__main__":
    unittest.main()
