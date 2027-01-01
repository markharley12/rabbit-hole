#!/usr/bin/env python3
"""Show where the courses made on this PC sit on the map, and move them to a better place.

    env -u PYTHONPATH python3 tools/move_courses.py                            # list them, with the sections each could go to
    env -u PYTHONPATH python3 tools/move_courses.py some-course=pipelining     # move one (or several)

Courses made before the map had sections sit on a whole area. Moving one only changes `nodeId` in its
course.json: progress, review dates and notes are saved under the course's id, and the app opens an
old lesson address at the new place, so nothing of his is lost.

Only courses that git does not track are moved, because the others are changed in the repo, with a pull
request. Nothing is written unless every move asked for is possible. Run it when no course is being
built, then `npm run build` to publish.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def places(map_path: Path) -> dict[str, list[dict]]:
    """Each node id with its path from the top, itself last."""
    found: dict[str, list[dict]] = {}

    def visit(node: dict, above: list[dict]) -> None:
        found[node["id"]] = [*above, node]
        for child in node.get("children", []):
            visit(child, found[node["id"]])

    visit(json.loads(map_path.read_text(encoding="utf-8"))["root"], [])
    return found


def tracked(path: Path, root: Path) -> bool:
    """Whether git has this file. Raises if git can't say, so that a doubt never counts as a no."""
    out = subprocess.run(["git", "-C", str(root), "ls-files", "--", str(path)], capture_output=True, text=True, check=True)
    return bool(out.stdout.strip())


def own_courses(root: Path) -> dict[str, tuple[str, Path, dict]]:
    """The courses git does not track: id -> (map file's folder, course.json, its contents)."""
    found = {}
    for path in sorted(root.glob("content/*/courses/*/course.json")):
        if not tracked(path, root):
            course = json.loads(path.read_text(encoding="utf-8"))
            found[course["id"]] = (path.parents[2].name, path, course)
    return found


def name_of(path: list[dict]) -> str:
    return " > ".join(node["name"] for node in path[1:]) or path[0]["name"]


def plan(moves: list[str], courses: dict, maps: dict[str, dict[str, list[dict]]]) -> tuple[list[tuple], list[str]]:
    """(course id, course.json, old node, new node) for every move, and what is wrong with the rest."""
    todo, problems = [], []
    for move in moves:
        course_id, _, node = move.partition("=")
        if course_id not in courses:
            problems.append(f"{course_id}: no such course here, or it is one that git tracks")
            continue
        field, path, course = courses[course_id]
        old = course["nodeId"]
        if node not in maps[field]:
            problems.append(f"{course_id}: {node!r} is not a place on the {field} map")
        elif node != old:
            todo.append((course_id, path, old, node))
    return todo, problems


def move(path: Path, old: str, new: str) -> None:
    """Change nodeId and nothing else, so the rest of the file stays byte for byte."""
    text = path.read_text(encoding="utf-8")
    changed, count = re.subn(r'("nodeId"\s*:\s*)' + re.escape(json.dumps(old)), lambda m: m[1] + json.dumps(new), text)
    if count != 1 or json.loads(changed)["nodeId"] != new:
        raise SystemExit(f"{path}: could not find its nodeId to change")
    path.write_text(changed, encoding="utf-8")


def main(argv: list[str] | None = None, root: Path = ROOT) -> int:
    parser = argparse.ArgumentParser(description="List the courses made on this PC, or move them on the map.")
    parser.add_argument("moves", nargs="*", metavar="course-id=node-id")
    args = parser.parse_args(argv)
    courses = own_courses(root)
    maps = {field: places(root / "public" / "content" / field / "map.json") for field in {c[0] for c in courses.values()}}

    if not args.moves:
        if not courses:
            print("No courses here but the ones in git.")
        for course_id, (field, _, course) in courses.items():
            path = maps[field].get(course["nodeId"])
            print(f"{course_id}: {course['title']}\n  on {course['nodeId']} ({name_of(path) if path else 'not on the map'})")
            print("  lessons: " + "; ".join(lesson["title"] for lesson in course["lessons"]))
            inside = path[-1].get("children", []) if path else []
            if inside:
                print("  could go to: " + ", ".join(node["id"] for node in inside))
        return 0

    todo, problems = plan(args.moves, courses, maps)
    if problems:
        print("Nothing was moved.\n" + "\n".join(problems), file=sys.stderr)
        return 1
    for course_id, path, old, new in todo:
        move(path, old, new)
        print(f"{course_id}: {old} -> {new} ({name_of(maps[courses[course_id][0]][new])})")
    if todo:
        undo = " ".join(f"{course_id}={old}" for course_id, _, old, _ in todo)
        print(f"Now run: npm run build\nTo undo: python3 tools/move_courses.py {undo}")
    else:
        print("They are all there already.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
