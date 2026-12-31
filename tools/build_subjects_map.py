#!/usr/bin/env python3
"""Build public/content/everything-else/map.json from the outlines beside its courses.

    env -u PYTHONPATH python3 tools/build_subjects_map.py

Reads `content/everything-else/outline/<subject>.txt`, one readable file per subject in the
order of SUBJECTS below, and `categories.json`, the published categories the outlines name.
Standard library only; the output is deterministic. A line of an outline is one of

    # computing | Computing                                          the subject: id | name
    ## operating-systems | Operating systems | anzsrc:460610         an area: id | name | matches
    - Scheduling | ccs:Scheduling | Round robin; Fair scheduling     a section: name | matches | topics

`matches` are the closest published categories, joined by " + ", or "-" when there is none.
A section's id is its name as a slug, unless it is given: `- Religion [religion-in-society] | ...`.

Courses, saved links and reading hang on ids, some of them only on Mark's PC, so this refuses to
write a map that has lost an id. To rename a section, give its old id in brackets.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from build_maths_map import BuildError, count, serialise, slugify  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
OUTLINE = REPO / "content" / "everything-else" / "outline"
OUTPUT = REPO / "public" / "content" / "everything-else" / "map.json"
# The order decides each subject's colour, so a new one goes at the end.
SUBJECTS = [
    "computing",
    "engineering-and-technology",
    "physics-and-astronomy",
    "chemistry-and-materials",
    "earth-and-climate",
    "life-sciences",
    "medicine-and-mind",
    "history",
    "society-and-economics",
    "language-thought-and-the-arts",
]
ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")


def matches_of(text: str, book: dict, where: str) -> list[dict]:
    """The published categories a line names, each as the app shows it."""
    if text == "-":
        return []
    found = []
    for ref in text.split(" + "):
        if ref not in book["categories"]:
            raise BuildError(f"{where}: {ref!r} is not in categories.json")
        scheme, _, code = ref.partition(":")
        entry = book["categories"][ref]
        label = book["schemes"][scheme]["short"]
        match = {"in": f"{label} {code}" if code != entry["name"] else label, "name": entry["name"]}
        if entry.get("url"):
            match["url"] = entry["url"]
        found.append(match)
    return found


def parse_outline(text: str, book: dict, file: str) -> dict:
    """One subject's node from its outline."""
    subject: dict | None = None
    for number, line in enumerate(text.splitlines(), 1):
        where = f"{file}:{number}"
        if not line.strip():
            continue
        mark, _, rest = line.partition(" ")
        parts = [part.strip() for part in rest.split(" | ")]
        if len(parts) != {"#": 2, "##": 3, "-": 3}.get(mark):
            raise BuildError(f"{where}: cannot read {line[:60]!r}")
        if mark == "#":
            if subject:
                raise BuildError(f"{where}: a second subject in one file")
            subject = {"id": parts[0], "name": parts[1], "rank": "Subject", "children": []}
            continue
        if not subject or (mark == "-" and not subject["children"]):
            raise BuildError(f"{where}: nothing above this line to put it in")
        if mark == "##":
            node = {"id": parts[0], "name": parts[1], "rank": "Area"}
        else:
            named = re.fullmatch(r"(.+?) \[([^\]]+)\]", parts[0])
            name, node_id = named.groups() if named else (parts[0], slugify(parts[0]))
            node = {"id": node_id, "name": name, "rank": "Section"}
        if not ID.fullmatch(node["id"]):
            raise BuildError(f"{where}: {node['id']!r} is not an id")
        if matches := matches_of(parts[1 if mark == "-" else 2], book, where):
            node["matches"] = matches
        if mark == "##":
            node["children"] = []
            subject["children"].append(node)
            continue
        node["items"] = [topic.strip() for topic in parts[2].split(";")]
        if not all(node["items"]) or len({t.lower() for t in node["items"]}) != len(node["items"]):
            raise BuildError(f"{where}: an empty topic, or the same one twice")
        subject["children"][-1]["children"].append(node)
    if not subject or not all(area["children"] for area in subject["children"]):
        raise BuildError(f"{file}: no subject, or an area with no sections")
    return subject


def ids_of(node: dict) -> list[str]:
    return [node["id"], *(i for child in node.get("children", []) for i in ids_of(child))]


def build_map(outlines: dict[str, str], book: dict) -> dict:
    """The whole document. Pure: no files."""
    root = {
        "id": "everything-else",
        "name": "Everything",
        "rank": "Map",
        "children": [parse_outline(text, book, f"{name}.txt") for name, text in outlines.items()],
    }
    ids = ids_of(root)
    if twice := sorted({i for i in ids if ids.count(i) > 1}):
        raise BuildError(f"ids used twice (name one with [another-id]): {', '.join(twice)}")
    return {
        "format": 1,
        "id": "everything-else",
        "title": "Everything outside maths",
        "totals": count(root),
        "sources": book["sources"] + [scheme["source"] for scheme in book["schemes"].values()],
        "root": root,
    }


def load(folder: Path = OUTLINE) -> dict:
    book = json.loads((folder / "categories.json").read_text(encoding="utf-8"))
    return build_map({name: (folder / f"{name}.txt").read_text(encoding="utf-8") for name in SUBJECTS}, book)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="write nothing; fail if the map is out of date")
    parser.add_argument("--drop-ids", action="store_true", help="allow ids to disappear: courses and links on them break")
    args = parser.parse_args(argv)
    try:
        document = load()
        old = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else None
        lost = sorted(set(ids_of(json.loads(old)["root"])) - set(ids_of(document["root"]))) if old else []
        if lost and not args.drop_ids:
            raise BuildError(f"these ids would disappear, and courses or links may hang on them: {', '.join(lost)}")
    except (BuildError, OSError, KeyError, json.JSONDecodeError) as error:
        print(f"build_subjects_map: {error}", file=sys.stderr)
        return 1
    text = serialise(document)
    if args.check:
        if text != old:
            print(f"build_subjects_map: {OUTPUT} is out of date", file=sys.stderr)
        return int(text != old)
    OUTPUT.write_text(text, encoding="utf-8")
    totals = document["totals"]
    print(f"wrote {OUTPUT}: {totals['nodes']} nodes, {totals['leaves']} sections, {totals['topics']} topics")
    return 0


if __name__ == "__main__":
    sys.exit(main())
