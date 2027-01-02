#!/usr/bin/env python3
"""Validate the courses under content/, and publish them into public/ only if they pass.

    env -u PYTHONPATH python3 tools/validate_courses.py            # check only
    env -u PYTHONPATH python3 tools/validate_courses.py --publish  # check, then copy into public/

What is checked, for every content/<field>/courses/<course-id>/:

- course.json and each lesson against schema/course.schema.json and schema/lesson.schema.json;
- an optional cheatsheet.json against schema/cheatsheet.schema.json: item ids unique, `lesson`
  one of the course's, Markdown (including the optional `cue`) checked as for lessons;
- optional `tunnels` in course.json: each `to` is another course of the same field, none repeats,
  and the `needs` tunnels never form a loop (a cycle of "do that first");
- steps, choice and order screens marked `review: true` (a boolean, schema only). Publishing lists
  them in the course's entry in index.json as `review: [{lesson, step}]`, for spaced review in the app;
- choice screens: exactly one right option (at least one when `multiple`), at least one wrong,
  distinct texts; order screens: `fixed` and `say` name real lines, three or more can move, distinct
  texts; a lesson has at least one step and at most half its screens are choice or order;
- an optional facts.json against schema/facts.schema.json: ids unique, every source used and open to
  anyone on the web (a chat is not a source), dates real and not in the future, every screen named
  by a fact, and wording about now ("the newest") backed by a fact with a date (`asOf`). In a subject
  with `facts: true` in schema/subjects.json it is required, and the lesson rules are others: at most
  5 screens, any number of quiz screens, no typed step needed, but the last screen is something to
  work out;
- the course hangs on a node that exists in public/content/<field>/map.json (any number of
  courses may share a node), its folder is named after the course's id, and ids are unique; every listed lesson has a file and every file is listed;
- every widget is in schema/widgets.json and its params match the schema there (and a box-diagram
  can be drawn: names fit, no arrow runs through a third box, its steps follow its arrows; and a
  drawing can be read: all in the picture, nothing hidden, no label over an edge or pointing at nothing);
- every answer key is re-derived with sympy from the step's `verify` expression over the
  lesson's data (keys are exact: 3/5, sqrt(15), 5m^2 - 12m + 9);
- known slips are not right answers, the first two hints don't give the key away, there is
  no raw HTML, and lesson:/node: links in Markdown resolve.

The files the map is made of, listed in schema/subjects.json: each exists, its totals are right,
and no node id is in two of them (an address such as #15Axx does not say which file it means).

Reading links are checked in a second pass, for every content/<field>/resources/<node-id>.json:
the file is named after its nodeId, which is a node of the map; ids are unique; every url is
https; `checked` is a real date that is not in the future; 1 to 30 resources. No URL is
fetched (this runs offline on every build): `checked` is a claim by whoever opened the link.

Publishing replaces public/content/<field>/courses/ with the validated files plus an
index.json the app reads to know which nodes have a course, and public/content/<field>/resources/
with the reading files plus an index.json of counts per node. Both folders are gitignored:
content/ is the source, public/ the checked copy.

Keys and verify expressions are parsed by a small recursive-descent parser written here,
mirroring src/lesson/expr.ts, which builds sympy objects directly. Nothing in the content
is passed to eval(), sympify() or parse_expr().
"""

from __future__ import annotations

import argparse
import datetime
import itertools
import json
import math
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

import sympy as sp
from jsonschema import Draft202012Validator
from jsonschema.exceptions import best_match
from referencing import Registry, Resource

ROOT = Path(__file__).resolve().parent.parent


class ExprError(ValueError):
    pass


# ---------------------------------------------------------------- the grammar

def normalise(text: str, keep_commas: bool) -> str:
    """Phone and maths characters to the plain grammar, as expr.ts normalise() does."""
    text = re.sub("[−–—]", "-", text)
    text = re.sub("[×·⋅∙]", "*", text)
    text = text.replace("÷", "/").replace("**", "^").replace("²", "^2").replace("³", "^3")
    if not keep_commas:
        text = text.replace(",", ".")
    return text.strip()


def tokenise(text: str, verify: bool) -> list[tuple[str, object]]:
    # Answers name single letters only, as in the app (A1 would be A·1 there);
    # verify expressions may name data and functions with digits (A1, sv).
    ident = re.compile(r"[A-Za-z][A-Za-z0-9]*" if verify else r"[A-Za-z]+")
    ops = "+-*/^()√" + ("," if verify else "")
    tokens: list[tuple[str, object]] = []
    i = 0
    while i < len(text):
        ch = text[i]
        if ch.isspace():
            i += 1
        elif ch.isdigit() or ch == ".":
            match = re.match(r"\d+\.?\d*|\.\d+", text[i:])
            if not match:
                raise ExprError(f"can't read the number at {text[i:]!r}")
            tokens.append(("num", sp.Rational(match.group(0))))
            i += len(match.group(0))
        elif ch.isalpha() and ch.isascii():
            match = ident.match(text, i)
            tokens.append(("id", match.group(0)))
            i = match.end()
        elif ch in ops:
            tokens.append(("op", ch))
            i += 1
        else:
            raise ExprError(f"{ch!r} is not allowed")
    return tokens


def _positive_first(v: sp.Matrix) -> sp.Matrix:
    """A sign convention so a computed singular vector is one definite vector."""
    for x in v:
        if x != 0:
            return v if sp.simplify(x) > 0 else -v
    return v


def _as_index(i: object) -> int:
    if not (isinstance(i, sp.Integer) or (isinstance(i, sp.Rational) and i.q == 1)) or int(i) < 1:
        raise ExprError(f"an index must be a whole number from 1, not {i}")
    return int(i)


def _matrix(x: object, what: str) -> sp.Matrix:
    if not isinstance(x, sp.MatrixBase):
        raise ExprError(f"{what} needs a matrix or vector")
    return sp.Matrix(x)


def _singular(A: sp.Matrix, i: int) -> tuple[sp.Expr, sp.Matrix]:
    """The i-th singular value (largest first) and its right singular vector."""
    gram = A.T * A
    pairs = sorted(((sp.nsimplify(val), mult, vecs) for val, mult, vecs in gram.eigenvects()), key=lambda p: -float(p[0]))
    flat = [(val, vecs) for val, mult, vecs in pairs for _ in range(mult)]
    if i > len(flat):
        raise ExprError(f"there is no singular value {i}")
    value, vecs = flat[i - 1]
    if len(vecs) > 1:
        raise ExprError(f"singular value {i} is repeated, so its vector is not unique")
    v = vecs[0]
    v = v / sp.sqrt((v.T * v)[0])
    return sp.sqrt(value), _positive_first(sp.simplify(v))


def _nullvec(M: sp.Matrix) -> sp.Matrix:
    basis = M.nullspace()
    if len(basis) != 1:
        raise ExprError(f"nullvec needs a one-dimensional null space, this one has dimension {len(basis)}")
    return basis[0]


def _solvefor(expr: sp.Expr, var: object) -> sp.Expr:
    if not isinstance(var, sp.Symbol):
        raise ExprError("solvefor(expression, letter)")
    roots = sp.solve(expr, var)
    if len(roots) != 1:
        raise ExprError(f"solvefor found {len(roots)} solutions, not one")
    return roots[0]


def _argmin(expr: sp.Expr, var: object) -> sp.Expr:
    if not isinstance(var, sp.Symbol):
        raise ExprError("argmin(expression, letter)")
    roots = [r for r in sp.solve(sp.diff(expr, var), var) if sp.diff(expr, var, 2).subs(var, r) > 0]
    if len(roots) != 1:
        raise ExprError(f"argmin found {len(roots)} minima, not one")
    return roots[0]


def _entry(M: object, i: object, j: object = None) -> sp.Expr:
    M = _matrix(M, "entry")
    if j is None:
        if 1 not in M.shape:
            raise ExprError("entry(M, i) is for vectors; use entry(M, row, column)")
        return list(M)[_as_index(i) - 1]
    return M[_as_index(i) - 1, _as_index(j) - 1]


def _sq(v: object) -> sp.Expr:
    v = _matrix(v, "sq")
    return sum(x**2 for x in v)


# Every function a verify expression may call. This is the whole vocabulary.
FUNCTIONS = {
    "sqrt": (1, lambda x: sp.sqrt(x)),
    "tr": (1, lambda M: _matrix(M, "tr").T),
    "pinv": (1, lambda M: _matrix(M, "pinv").pinv()),
    "rank": (1, lambda M: sp.Integer(_matrix(M, "rank").rank())),
    "det": (1, lambda M: _matrix(M, "det").det()),
    "sq": (1, _sq),
    "unit": (1, lambda v: _matrix(v, "unit") / sp.sqrt(_sq(v))),
    "dot": (2, lambda u, v: (_matrix(u, "dot").T * _matrix(v, "dot"))[0]),
    "entry": ((2, 3), _entry),
    "eye": (1, lambda n: sp.eye(_as_index(n))),
    "eigs": (1, lambda M: sp.Matrix(sorted((sp.nsimplify(e) for e in _matrix(M, "eigs").eigenvals(multiple=True)), key=lambda e: -float(e)))),
    "sv": (2, lambda A, i: _singular(_matrix(A, "sv"), _as_index(i))[0]),
    "rsv": (2, lambda A, i: _singular(_matrix(A, "rsv"), _as_index(i))[1]),
    "lsv": (2, lambda A, i: sp.simplify(_matrix(A, "lsv") * _singular(_matrix(A, "lsv"), _as_index(i))[1] / _singular(_matrix(A, "lsv"), _as_index(i))[0])),
    "nullvec": (1, lambda M: _nullvec(_matrix(M, "nullvec"))),
    "expand": (1, lambda e: sp.expand(e)),
    "solvefor": (2, _solvefor),
    "argmin": (2, _argmin),
    "vec": (None, lambda *xs: sp.Matrix(list(xs))),
}


class Parser:
    """Recursive descent over the answer grammar (src/lesson/expr.ts), building sympy.

    In key mode (verify=False) it accepts exactly what the app accepts. In verify mode it
    also allows data names, the FUNCTIONS above, and commas between arguments.
    """

    def __init__(self, text: str, vars: list[str], data: dict | None = None, verify: bool = False):
        self.verify = verify
        self.tokens = tokenise(normalise(text, keep_commas=verify), verify)
        self.symbols = {v: sp.Symbol(v) for v in vars}
        self.data = data or {}
        self.at = 0
        if not self.tokens:
            raise ExprError("empty")

    def parse(self):
        tree = self.sum()
        if self.at < len(self.tokens):
            raise ExprError(f"unexpected {self.tokens[self.at][1]!r}")
        return tree

    def peek(self):
        return self.tokens[self.at] if self.at < len(self.tokens) else None

    def is_op(self, v: str) -> bool:
        token = self.peek()
        return token is not None and token[0] == "op" and token[1] == v

    def expect(self, v: str):
        if not self.is_op(v):
            raise ExprError(f'expected "{v}"')
        self.at += 1

    def call(self, name: str):
        arity, fn = FUNCTIONS[name]
        self.expect("(")
        args = [self.sum()]
        while self.verify and self.is_op(","):
            self.at += 1
            args.append(self.sum())
        self.expect(")")
        if arity is not None and len(args) not in (arity if isinstance(arity, tuple) else (arity,)):
            raise ExprError(f"{name} takes {arity} argument(s), got {len(args)}")
        return fn(*args)

    def identifier(self, name: str):
        if name == "sqrt" or (self.verify and name in FUNCTIONS):
            if not self.is_op("("):
                raise ExprError(f"{name} needs brackets")
            return self.call(name)
        if self.verify and name in self.data:
            return self.data[name]
        if name in self.symbols:
            return self.symbols[name]
        if self.verify and len(name) == 1:
            # A verify expression may use letters the answer does not (c in solvefor(c + 2m - 3, c)).
            return self.symbols.setdefault(name, sp.Symbol(name))
        if not self.verify:
            # As in the app: a run of declared letters is their product.
            missing = [letter for letter in name if letter not in self.symbols]
            if not missing:
                return sp.Mul(*(self.symbols[letter] for letter in name))
        raise ExprError(f"unknown name {name!r}")

    def atom(self):
        token = self.peek()
        if token is None:
            raise ExprError("it ends too early")
        kind, value = token
        self.at += 1
        if kind == "num":
            return value
        if kind == "id":
            return self.identifier(value)
        if value == "(":
            inner = self.sum()
            self.expect(")")
            return inner
        if value == "√":
            return sp.sqrt(self.power())
        raise ExprError(f"{value!r} can't go there")

    def power(self):
        base = self.atom()
        if self.is_op("^"):
            self.at += 1
            return base ** self.unary()
        return base

    def unary(self):
        if self.is_op("-"):
            self.at += 1
            return -self.unary()
        if self.is_op("+"):
            self.at += 1
            return self.unary()
        return self.power()

    def starts_factor(self) -> bool:
        token = self.peek()
        return token is not None and (token[0] == "id" or (token[0] == "op" and token[1] in "(√"))

    def product(self):
        left = self.unary()
        while True:
            if self.is_op("*"):
                self.at += 1
                left = left * self.unary()
            elif self.is_op("/"):
                self.at += 1
                left = left / self.unary()
            elif self.starts_factor():
                left = left * self.power()
            else:
                return left

    def sum(self):
        left = self.product()
        while self.is_op("+") or self.is_op("-"):
            op = self.tokens[self.at][1]
            self.at += 1
            right = self.product()
            left = left + right if op == "+" else left - right
        return left


def parse_key(text: str, vars: list[str]):
    return Parser(text, vars).parse()


def parse_verify(text: str, vars: list[str], data: dict):
    return Parser(text, vars, data, verify=True).parse()


def to_sympy(value) -> object:
    """A lesson data value (number, vector, matrix) as sympy. Vectors become columns."""
    entry = lambda x: sp.Integer(x) if isinstance(x, int) else parse_key(str(x), [])
    if isinstance(value, list) and value and isinstance(value[0], list):
        return sp.Matrix([[entry(x) for x in row] for row in value])
    if isinstance(value, list):
        return sp.Matrix([entry(x) for x in value])
    return entry(value)


# ---------------------------------------------------------------- comparing

def is_zero(x) -> bool:
    if isinstance(x, sp.MatrixBase):
        return all(is_zero(e) for e in x)
    return sp.simplify(sp.expand(x)) == 0


def shape_key(answer: dict, vars: list[str]):
    keys = [parse_key(f["key"], vars) for f in answer["fields"]]
    if "matrix" in answer:
        rows, cols = answer["matrix"]
        if rows * cols != len(keys):
            raise ExprError(f"matrix {rows}x{cols} needs {rows * cols} fields, has {len(keys)}")
        return sp.Matrix(rows, cols, keys)
    if len(keys) > 1:
        return sp.Matrix(keys)
    return keys[0]


def conform(computed, key):
    """Bring the verify result to the key's shape (1×1 to scalar, row to column)."""
    if isinstance(key, sp.MatrixBase):
        if not isinstance(computed, sp.MatrixBase):
            raise ExprError(f"verify gives a number, the answer has {len(key)} boxes")
        if computed.shape != key.shape and 1 in computed.shape and 1 in key.shape and len(computed) == len(key):
            computed = computed.reshape(*key.shape)
        if computed.shape != key.shape:
            raise ExprError(f"verify gives shape {computed.shape}, the answer is {key.shape}")
        return computed
    if isinstance(computed, sp.MatrixBase):
        if computed.shape != (1, 1):
            raise ExprError(f"verify gives shape {computed.shape}, the answer is one number")
        return computed[0]
    return computed


def matches(key, computed, accept: list[str]) -> bool:
    if is_zero(key - computed):
        return True
    if "negated" in accept and is_zero(key + computed):
        return True
    if "multiple" in accept and isinstance(key, sp.MatrixBase):
        pivot = next((i for i, x in enumerate(computed) if not is_zero(x)), None)
        if pivot is not None and not is_zero(key[pivot]):
            return is_zero(key - computed * (key[pivot] / computed[pivot]))
    return False


def decimal_form(x) -> str | None:
    """0.6 for 3/5, when the key is a terminating decimal with three places or fewer."""
    if isinstance(x, sp.Rational) and not isinstance(x, sp.Integer):
        for places in (1, 2, 3):
            scaled = x * 10**places
            if scaled.q == 1:
                return f"{float(x):.{places}f}"
    return None


# ---------------------------------------------------------------- checking content

MATH = re.compile(r"\$\$.+?\$\$|\$[^$]+?\$", re.S)
LINK = re.compile(r"\]\(([^)\s]+)\)")


class Report:
    def __init__(self):
        self.errors: list[str] = []

    def add(self, where: str, message: str):
        self.errors.append(f"{where}: {message}")


def load_json(path: Path, report: Report):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        report.add(str(path), f"cannot read: {error}")
        return None


def validators(schema_dir: Path):
    course = json.loads((schema_dir / "course.schema.json").read_text())
    lesson = json.loads((schema_dir / "lesson.schema.json").read_text())
    cheatsheet = json.loads((schema_dir / "cheatsheet.schema.json").read_text())
    facts = json.loads((schema_dir / "facts.schema.json").read_text())
    registry = Registry().with_resources([(s["$id"], Resource.from_contents(s)) for s in (course, lesson, cheatsheet, facts)])
    widgets = json.loads((schema_dir / "widgets.json").read_text())["widgets"]
    return (
        Draft202012Validator(course, registry=registry),
        Draft202012Validator(lesson, registry=registry),
        Draft202012Validator(cheatsheet, registry=registry),
        Draft202012Validator(facts, registry=registry),
        {name: Draft202012Validator(spec["params"]) for name, spec in widgets.items()},
    )


def schema_errors(validator, document, where: str, report: Report) -> bool:
    found = sorted(validator.iter_errors(document), key=lambda e: [str(p) for p in e.absolute_path])
    for error in found:
        # "is not valid under any of the given schemas" says nothing; name the likeliest cause.
        if error.context:
            error = best_match(error.context)
        path = "/".join(str(p) for p in error.absolute_path) or "(top)"
        report.add(where, f"{path}: {error.message}")
    return bool(found)


def markdown_strings(block: dict):
    """Every Markdown string in a block, with a name for messages."""
    for key in ("why", "prompt", "body", "solution", "hint"):
        if key in block:
            yield key, block[key]
    # choice: every option's text and reason; order: every line, and the per-line nudges.
    for i, option in enumerate(block.get("options", [])):
        yield f"options/{i}/text", option["text"]
        yield f"options/{i}/say", option["say"]
    for i, item in enumerate(block.get("items", [])):
        yield f"items/{i}/text", item["text"]
        if "say" in item:
            yield f"items/{i}/say", item["say"]
    for name, text in block.get("say", {}).items():
        yield f"say/{name}", text
    for i, item in enumerate(block.get("define", [])):
        yield f"define/{i}", item["meaning"]
    for i, hint in enumerate(block.get("hints", [])):
        yield f"hints/{i}", hint
    if "check" in block:
        yield "check/say", block["check"]["say"]
    answer = block.get("answer", {})
    if "acceptNote" in answer:
        yield "answer/acceptNote", answer["acceptNote"]
    for i, slip in enumerate(answer.get("slips", [])):
        if "say" in slip:
            yield f"answer/slips/{i}/say", slip["say"]
    for key in ("widget",):
        if key in block and "caption" in block[key]:
            yield "widget/caption", block[key]["caption"]


def check_markdown(text: str, where: str, lesson_ids: set[str], node_ids: set[str], report: Report):
    prose = MATH.sub("", text)
    if prose.count("$") % 2:
        report.add(where, "an unmatched $")
    if re.search(r"<[A-Za-z!/]", prose):
        report.add(where, "raw HTML is not allowed in Markdown")
    for target in LINK.findall(prose):
        if target.startswith(("https://", "http://")):
            continue
        kind, _, name = target.partition(":")
        if kind == "lesson" and name in lesson_ids:
            continue
        if kind == "node" and name in node_ids:
            continue
        report.add(where, f"link {target!r} does not resolve (use https://…, lesson:<id> or node:<id>)")


def check_widget(widget: dict, where: str, widget_validators: dict, report: Report):
    validator = widget_validators.get(widget["name"])
    if validator is None:
        report.add(where, f"no widget called {widget['name']!r} in schema/widgets.json")
        return
    if "sound" in widget:
        if widget["name"] == "notes":
            report.add(where, "the widget `notes` is the sound already: leave `sound` out")
        else:
            check_widget({"name": "notes", "params": widget["sound"]}, f"{where} sound", widget_validators, report)
    at = f"{where} ({widget['name']} params)"
    params = widget.get("params", {})
    if schema_errors(validator, params, at, report):
        return
    if widget["name"] == "box-diagram":
        check_box_diagram(params, at, report)
    if widget["name"] == "drawing":
        check_drawing(params, at, report)
    if widget["name"] == "graph":
        check_graph(params, at, report)
    if widget["name"] == "chance":
        check_chance(params, at, report)
    if widget["name"] == "notes":
        check_notes(params, at, report)
    if widget["name"] == "cores":
        check_cores(params, at, report)
    if widget["name"] == "lookup":
        check_lookup(params, at, report)
    if widget["name"] == "logic":
        check_logic(params, at, report)
    if widget["name"] == "truss":
        check_truss(params, at, report)
    if widget["name"] == "network":
        check_network(params, at, report)


def check_chance(params: dict, where: str, report: Report):
    """Chances that are chances: names that differ, no share below nothing, a temperature inside its range."""
    names, weights = [o["name"] for o in params["outcomes"]], [o["weight"] for o in params["outcomes"]]
    if len(set(names)) < len(names):
        report.add(where, "two outcomes have the same name")
    heat = params.get("temperature")
    if heat and not heat["min"] <= heat["start"] <= heat["max"]:
        report.add(where, "temperature: start must lie from min to max")
    if not heat and (min(weights) < 0 or sum(weights) <= 0):
        report.add(where, "a weight is a share: none below 0, and not all 0 (scores need a `temperature`)")


PURE_FROM = 200  # Hz: a phone's small speaker hardly gives a lower pure tone; with overtones the ear fills it in


def check_notes(params: dict, where: str, report: Report):
    """Notes that can be told apart and heard on a phone, and buttons and a slider that name real ones."""
    notes, slider, play = params["notes"], params.get("slider"), params.get("play", [])
    ids = [n["id"] for n in notes]
    for what, names in (("notes have the same id", ids), ("notes have the same name", [n["name"] for n in notes]), ("play buttons have the same name", [p["name"] for p in play])):
        if len(set(names)) < len(names):
            report.add(where, f"two {what}")
    for button in play:
        if unknown := sorted(set(button["notes"]) - set(ids)):
            report.add(where, f"play {button['name']!r}: no such note: {unknown}")
        if not button.get("inTurn") and len(set(button["notes"])) < len(button["notes"]):
            report.add(where, f"play {button['name']!r}: the same note twice at once sounds like once")
        if "seconds" in button and not button.get("inTurn"):
            report.add(where, f"play {button['name']!r}: `seconds` is for notes `inTurn`; notes together last until he stops them")
    keyless = {n["id"] for n in notes if n.get("noKey")}
    if lost := sorted(keyless - {i for button in play for i in button["notes"]} | keyless & {slider["note"] if slider else None}):
        report.add(where, f"noKey: only for a note that a play button uses and the slider does not move: {lost}")
    if len(keyless) == len(notes):
        report.add(where, "every note has noKey: leave at least one key to tap")
    pitches = [n["hz"] for n in notes]
    if slider:
        moved = next((n["hz"] for n in notes if n["id"] == slider["note"]), None)
        if moved is None:
            report.add(where, f"slider: no such note: {slider['note']!r}")
        elif not slider["min"] <= moved <= slider["max"] or slider["min"] == slider["max"]:
            report.add(where, f"slider: its note starts at {moved} Hz, which must lie from min to max")
        elif abs((steps := (moved - slider["min"]) / slider["step"]) - round(steps)) > 1e-6:
            report.add(where, f"slider: {moved} Hz is not a whole number of steps from min, so the slider cannot stand on it")
        pitches.append(slider["min"])
    if (params.get("overtones") == 1 or params.get("pureSwitch")) and min(pitches) < PURE_FROM:
        report.add(where, f"a phone hardly gives a pure tone below {PURE_FROM} Hz: go higher, or give the notes overtones and no pureSwitch")
    if params.get("overtones") == 1 and params.get("pureSwitch"):
        report.add(where, "pureSwitch does nothing when the notes are pure already (overtones 1)")
    if "wave" in params and params["wave"] * min(pitches) < 2000:
        report.add(where, f"wave: {params['wave']} ms shows less than two swings of the lowest note; draw at least {-(-2000 // min(pitches)):.0f}")


def cores_write(op: dict) -> str:
    """A line of a program as the app writes it (write in src/widgets/cores-math.ts)."""
    if "load" in op:
        return f"{op['to']} = {op['load']}"
    if "store" in op:
        return f"{op['store']} = {op['from']}"
    if "set" in op:
        return f"{op['set']} = {op['to']}"
    if "swap" in op:
        return f"{op['to']} = swap({op['swap']}, {op['with']})"
    if "add" in op:
        return f"{op['to']} = add({op['add']}, {op['by']})"
    if "goto" in op:
        return f"if {op['if']}: go to {op['goto']}" if "if" in op else f"go to {op['goto']}"
    return "fence"


def cores_endings(params: dict, most: int = 20000):
    """Every way the programs can end, as a set of tuples of the watched values. The order is all that differs, so caches are
    left out: they change what a step costs, never what it reads. ValueError when it cannot be run or never ends."""
    programs, buffered = [c["code"] for c in params["cores"]], params.get("buffers", False)
    watch = params.get("watch", [])

    def work(text, registers):
        value = graph_formula(str(text), list(registers))(registers)
        return int(value) if value == int(value) else value

    def after(state, core):
        """The states one step or one sent store of this core leads to."""
        at, registers, memory, buffers = state
        put = lambda t, v: t[:core] + (v,) + t[core + 1:]
        mine, waits = dict(registers[core]), buffers[core]
        cells = dict(memory)
        if waits:
            yield at, registers, tuple({**cells, waits[0][0]: waits[0][1]}.items()), put(buffers, waits[1:])
        if at[core] >= len(programs[core]):
            return
        op, go = programs[core][at[core]], at[core] + 1
        if "load" in op:
            mine[op["to"]] = next((v for n, v in reversed(waits) if n == op["load"]), cells[op["load"]])
        elif "store" in op:
            if buffered:
                waits = waits + ((op["store"], work(op["from"], mine)),)
            else:
                cells[op["store"]] = work(op["from"], mine)
        elif "set" in op:
            mine[op["set"]] = work(op["to"], mine)
        elif "goto" in op:
            go = op["goto"] - 1 if "if" not in op or work(op["if"], mine) != 0 else go
        else:
            cells.update(waits)
            waits = ()
            if "fence" not in op:
                name = op.get("swap") or op["add"]
                old = cells[name]
                cells[name] = work(op["with"], mine) if "swap" in op else old + work(op["by"], mine)
                mine[op["to"]] = old
        yield put(at, go), put(registers, tuple(sorted(mine.items()))), tuple(cells.items()), put(buffers, waits)

    none = tuple(() for _ in programs)
    start = (tuple(0 for _ in programs), none, tuple((c["name"], c["value"]) for c in params["memory"]), none)
    seen, queue, ends = {start}, [start], set()
    while queue:
        state = queue.pop()
        nexts = [s for core in range(len(programs)) for s in after(state, core)]
        if not nexts:
            has = {**{k: v for r in state[1] for k, v in r}, **dict(state[2])}
            ends.add(tuple(has.get(w) for w in watch))
        for s in nexts:
            if s not in seen:
                seen.add(s)
                queue.append(s)
        if len(seen) > most:
            raise ValueError(f"more than {most} different states: shorten the programs, or let no loop count upward")
    if not ends:
        raise ValueError("no order of steps lets every core finish")
    return ends


def check_cores(params: dict, where: str, report: Report):
    """Programs that run in every order he can choose, fit their column, and end in as many ways as they say."""
    cells, cores, watch = [c["name"] for c in params["memory"]], params["cores"], params.get("watch", [])
    if len(set(cells)) < len(cells) or len({c["name"] for c in cores}) < len(cores):
        return report.add(where, "two cells or two cores have the same name")
    sets, touched = [], set()
    for core in cores:
        code = core["code"]
        sets.append({op.get("to") if "set" not in op else op["set"] for op in code if set(op) & {"load", "set", "swap", "add"}})
        for n, op in enumerate(code, 1):
            here, text = f"{core['name']} line {n}", cores_write(op)
            room = {1: 40, 2: 16, 3: 10}[len(cores)]
            if len(text) > 2 * room:
                report.add(where, f"{here}: {text!r} is too long for its column (at most {2 * room} characters, {room} to stay on one line)")
            cell = op.get("load") or op.get("store") or op.get("swap") or op.get("add")
            if cell and cell not in cells:
                return report.add(where, f"{here}: no cell {cell!r} in memory")
            touched.add(cell)
            if op.get("goto", 1) > len(code) + 1:
                return report.add(where, f"{here}: goes to line {op['goto']}, past the end (line {len(code) + 1} means finished)")
    if both := sorted(set().union(*sets) & set(cells)):
        return report.add(where, f"{both}: a register and a cell need different names")
    if idle := [c for c in cells if c not in touched]:
        report.add(where, f"no program uses {idle}")
    for w in watch:
        if w not in cells and sum(w in s for s in sets) != 1:
            return report.add(where, f"watch {w!r}: it must be a cell, or a register of exactly one core")
    if params.get("endings") and not watch:
        return report.add(where, "endings needs watch: the registers and cells that tell the endings apart")
    try:
        ends = cores_endings(params)
    except ValueError as error:
        return report.add(where, f"the programs do not run: {error}")
    if params.get("endings") and len(ends) != params["endings"]:
        told = "; ".join(", ".join(f"{w} = {v}" for w, v in zip(watch, end)) for end in sorted(ends, key=str)[:20])
        report.add(where, f"endings: there are {len(ends)}, not {params['endings']}: {told}")


def lookup_count(params: dict, table: dict) -> int:
    """Misses, or wrong guesses, over the run (play in src/widgets/lookup-math.ts)."""
    bad, sets, ways = 0, [[] for _ in range(table.get("sets", 1))], table.get("ways", 1)
    bits, kept, history = table.get("bits", 2), 2 ** table.get("history", 0), 0
    counters, at = [table.get("start", 0)] * table.get("entries", 1), {b["name"]: b["at"] for b in params.get("branches", [])}
    for request in params["run"].split(" "):
        if params["keeps"] == "blocks":
            block = int(request, 0 if request.startswith("0x") else 10) // params.get("block", 1)
            held = sets[block % len(sets)]  # the block used longest ago first
            bad += block not in held
            held[:] = ([b for b in held if b != block] + [block])[-ways:]
        else:
            taken, entry = request.endswith("T"), (at[request[:-1]] ^ history) % len(counters)
            bad += (counters[entry] >= 2 ** (bits - 1)) != taken
            counters[entry] = max(0, min(2 ** bits - 1, counters[entry] + (1 if taken else -1)))
            history = (2 * history + taken) % kept
    return bad


def check_lookup(params: dict, where: str, report: Report):
    """Requests of the right kind, tables of the right kind that fit a phone, and counts that are true."""
    blocks, run, tables = params["keeps"] == "blocks", params["run"].split(" "), params["tables"]
    if wrong := [r for r in run if r[0].isdigit() != blocks]:
        return report.add(where, f"run: {wrong[0]!r} is not {'a number' if blocks else 'a branch with T or N, such as AT'}")
    if len(run) > 24:
        return report.add(where, f"run: {len(run)} requests; at most 24")
    if len({t["name"] for t in tables}) < len(tables):
        return report.add(where, "two tables have the same name")
    if stray := sorted(set(params) & ({"branches"} if blocks else {"item", "block"})):
        report.add(where, f"{stray} means nothing with keeps {params['keeps']!r}")
    names = [b["name"] for b in params.get("branches", [])]
    if not blocks and sorted(names) != sorted({r[:-1] for r in run}):
        return report.add(where, "branches: list each branch in run once, with its number, and no other")
    for t in tables:
        here = f"table {t['name']!r}"
        if stray := sorted(set(t) & ({"entries", "bits", "start", "history"} if blocks else {"sets", "ways"})):
            return report.add(where, f"{here}: {stray} means nothing with keeps {params['keeps']!r}")
        if missing := [k for k in (["ways"] if blocks else ["entries"]) if k not in t]:
            return report.add(where, f"{here}: give {missing[0]}")
        if blocks and t.get("sets", 1) * t["ways"] > 16:
            report.add(where, f"{here}: {t.get('sets', 1) * t['ways']} places; at most 16 fit")
        if t.get("start", 0) >= 2 ** t.get("bits", 2):
            return report.add(where, f"{here}: start {t['start']} does not fit in {t.get('bits', 2)} bits")
        if "count" in t and (real := lookup_count(params, t)) != t["count"]:
            report.add(where, f"{here}: count is {real}, not {t['count']}")


def check_logic(params: dict, where: str, report: Report):
    """A circuit that settles, with every part on the grid and no wire lying on a part or on another wire (the sums are those of src/widgets/logic-math.ts)."""
    inputs, gates, lamps, cols = params["inputs"], params["gates"], params["lamps"], params["cols"]
    parts = inputs + gates
    ids = [p["id"] for p in parts]
    if len(set(ids)) < len(ids) or len({l["name"] for l in lamps}) < len(lamps):
        return report.add(where, "two parts have the same id, or two lamps the same name")
    known = {*ids, *(g["id"] + ".carry" for g in gates if g["kind"] == "adder")}
    named = {r for g in gates for r in g["in"]} | {l["from"] for l in lamps} | {b for r in params.get("read", []) for b in r["bits"]}
    if missing := sorted(named - known):
        return report.add(where, f"no such input or gate: {missing}")
    for g in gates:
        few, many = {"not": (1, 1), "adder": (2, 3)}.get(g["kind"], (2, 3))
        if not few <= len(g["in"]) <= many:
            report.add(where, f"gate {g['id']}: a {g['kind']} takes {few if few == many else f'{few} or {many}'} inputs, not {len(g['in'])}")
    if unused := sorted(i for i in ids if i not in named and i + ".carry" not in named):
        report.add(where, f"nothing uses {unused}")
    spots = [(p.get("id") or p["name"], p["col"], p["row"]) for p in parts + lamps]
    for i, (a, col, row) in enumerate(spots):
        if col > cols or row > params["rows"] or row * 2 != int(row * 2):
            return report.add(where, f"{a} is off the grid of {cols} columns and {params['rows']} rows (half rows are allowed)")
        for b, col2, row2 in spots[i + 1:]:
            if col == col2 and abs(row - row2) < 1:
                report.add(where, f"{a} and {b} overlap: keep parts in one column a whole row apart")
    wires = logic_wires(params)
    boxes = [(p["id"], *logic_place(p["col"], p["row"], cols)) for p in parts] + [(l["name"], *logic_place(l["col"], l["row"], cols)) for l in lamps]
    pieces = [(w[0], w[1], a, b) for w in wires for a, b in zip(w[2], w[2][1:]) if a != b]
    for source, to, a, b in pieces:
        for name, x, y in boxes:
            if name not in (source.split(".")[0], to) and min(a[0], b[0]) < x + 22 and max(a[0], b[0]) > x - 22 and min(a[1], b[1]) < y + 15 and max(a[1], b[1]) > y - 15:
                report.add(where, f"the wire from {source} to {to} runs over {name}: move one of them, half a row can be enough")
        if min(a[1], b[1]) < 1:
            report.add(where, f"the wire from {source} to {to} leaves the picture at the top: move the circuit down a row")
    for i, (s1, t1, a, b) in enumerate(pieces):
        for s2, t2, c, d in pieces[i + 1:]:
            for flat in (0, 1):  # both upright, or both level, on nearly the same line, over a shared stretch
                if s1 != s2 and a[flat] == b[flat] and c[flat] == d[flat] and abs(a[flat] - c[flat]) < 2.5 and min(max(a[1 - flat], b[1 - flat]), max(c[1 - flat], d[1 - flat])) - max(min(a[1 - flat], b[1 - flat]), min(c[1 - flat], d[1 - flat])) > 1:
                    report.add(where, f"the wires {s1} to {t1} and {s2} to {t2} lie on each other: move a part by half a row or swap two inputs")
    # Every setting he can reach by flipping one input at a time, from the start.
    start = logic_settle(gates, {i["id"]: i.get("on", False) for i in inputs}, {})
    reached, queue, shows, remembers = set(), [start], {}, False
    while queue:
        now = queue.pop()
        if now is None:
            return report.add(where, "some setting never settles: a gate feeds itself round a ring that keeps changing")
        key = tuple(sorted(now.items()))
        if key in reached or len(reached) > 2000:
            continue
        reached.add(key)
        setting, out = tuple(now[i["id"]] for i in inputs), tuple(now[l["from"]] for l in lamps)
        remembers |= shows.setdefault(setting, out) != out
        for i in inputs:
            if params.get("delay"):
                later = {**now, i["id"]: not now[i["id"]]}
                for _ in range(4 * len(gates) + 4):
                    before, later = later, logic_tick(gates, later)
                if later != before:
                    return report.add(where, "delay: after some flip the gates change for ever, step after step")
            queue.append(logic_settle(gates, {**{j["id"]: now[j["id"]] for j in inputs}, i["id"]: not now[i["id"]]}, now))
    for n, lamp in enumerate(lamps):
        if len({out[n] for out in shows.values()}) == 1 and not remembers:
            report.add(where, f"lamp {lamp['name']} never changes, whatever he taps")
    if params.get("table") and params.get("delay"):
        report.add(where, "table and delay do not go together: a half-settled circuit has no row")
    if params.get("table") and (len(inputs) > 3 or remembers):
        report.add(where, "table: only for at most 3 inputs, and not for a circuit that remembers (the same row would have two answers)")


def logic_tick(gates: list, now: dict) -> dict:
    """One gate delay on: every gate at once answers to what its inputs were (tick in src/widgets/logic-math.ts)."""
    then = dict(now)
    for g in gates:
        alone = logic_settle([{**g, "in": [f"in{n}" for n in range(len(g["in"]))]}], {f"in{n}": now.get(i, False) for n, i in enumerate(g["in"])}, {})
        then.update({k: v for k, v in alone.items() if not re.fullmatch(r"in\d", k)})
    return then


def logic_settle(gates: list, inputs: dict, before: dict):
    now = {**before, **inputs}
    for _ in range(2 * len(gates) + 3):
        was = dict(now)
        for g in gates:
            v = [now.get(i, False) for i in g["in"]]
            now[g["id"]] = {"not": not v[0], "and": all(v), "or": any(v), "nand": not all(v), "nor": not any(v)}.get(g["kind"], sum(v) % 2 == 1)
            if g["kind"] == "adder":
                now[g["id"] + ".carry"] = sum(v) >= 2
        if now == was:
            return now
    return None


def logic_place(col: float, row: float, cols: int) -> tuple:
    return 26 + (col - 1) * 268 / (cols - 1), (row - 0.5) * 40 + 4


def logic_wires(params: dict) -> list:
    """(source, target, corners) of every wire."""
    cols, parts = params["cols"], params["inputs"] + params["gates"]
    source = {}
    for p in parts:
        x, y = logic_place(p["col"], p["row"], cols)
        adder = p.get("kind") == "adder"
        source[p["id"]] = (p["col"], p["row"], x + (22 if "kind" in p else 16), y - 7 * adder)
        if adder:
            source[p["id"] + ".carry"] = (p["col"], p["row"], x + 22, y + 7)
    room = 268 / (cols - 1) - 44

    def lane(i, col):
        near = [j for j in source if source[j][0] == source[i][0]]
        return logic_place(col, 1, cols)[0] + 22 + room / 2 + (near.index(i) / (len(near) - 1) - 0.5 if len(near) > 1 else 0) * room * 0.6

    def run(i, to, col, row, pin, wide):
        scol, srow, sx, sy = source[i]
        tx, ty = logic_place(col, row, cols)
        end = (tx - wide, ty + pin)
        if col > scol:
            clear = not any(scol < p["col"] < col and abs(logic_place(1, p["row"], cols)[1] - sy) < 17 for p in parts)
            x = lane(i, col - 1 if clear else scol)
            return i, to, [(sx, sy), (x, sy), (x, end[1]), end]
        up = row <= srow
        y = logic_place(1, srow, cols)[1] + (-17 if up else 17)
        left = end[0] - (7 if up else 12)
        return i, to, [(sx, sy), (lane(i, scol), sy), (lane(i, scol), y), (left, y), (left, end[1]), end]

    pins = {1: [0], 2: [-8, 8], 3: [-10, 0, 10]}
    return [run(i, g["id"], g["col"], g["row"], pins[len(g["in"])][n], 22) for g in params["gates"] for n, i in enumerate(g["in"])] + [run(l["from"], l["name"], l["col"], l["row"], 0, 13) for l in params["lamps"]]


def check_truss(params: dict, where: str, report: Report):
    """A truss that stands up, whose forces can be worked out, inside the picture (the sums are those of src/widgets/truss-math.ts)."""
    joints, bars, load = {j["id"]: j["at"] for j in params["joints"]}, params["bars"], params["load"]
    if len(joints) < len(params["joints"]):
        report.add(where, "joint ids repeat")
    named = {*(e for bar in bars for e in bar), params["pin"], params["roller"], load["at"], *load["joints"]}
    if missing := sorted(named - set(joints)):
        return report.add(where, f"no such joint: {missing}")
    if len({frozenset(bar) for bar in bars}) < len(bars) or any(a == b for a, b in bars):
        return report.add(where, "a bar joins two different joints, and only one bar joins the same two")
    if params["pin"] == params["roller"]:
        return report.add(where, "pin and roller must be two different joints")
    if load["at"] not in load["joints"]:
        report.add(where, "load: `at` must be one of its `joints`")
    if on := sorted({params["pin"], params["roller"]} & set(load["joints"])):
        report.add(where, f"a load on {on} goes straight into its support: leave it out of the load's joints")
    lowest = max(y for _, y in joints.values())
    for i, (x, y) in joints.items():
        above, below = 10, 10
        if i in (params["pin"], params["roller"]):
            below = 38
        if i in load["joints"]:
            above, below = (above, 56) if y == lowest else (56, below)
        if x < 20 or x > DRAW_WIDTH - 20 or y < above or y > params["height"] - below:
            report.add(where, f"joint {i} is too near the edge: keep 20 at the sides, {above} above and {below} below it, for its support and load")
        for j, other in joints.items():
            if i < j and math.dist((x, y), other) < 30:
                report.add(where, f"joints {i} and {j} are closer than 30: too close to tap apart")
        for a, b in bars:
            if i not in (a, b) and crosses(joints[a], joints[b], (x, y), (8, 8)):
                report.add(where, f"bar {a}{b} runs through joint {i}: make it two bars")
    if len(bars) + 3 != 2 * len(joints):
        few = len(bars) + 3 < 2 * len(joints)
        return report.add(where, f"{len(joints)} joints need {2 * len(joints) - 3} bars, not {len(bars)}: " + ("it would fold" if few else "the forces could not be worked out by balance alone"))
    if not truss_stands(joints, bars, params["pin"], params["roller"]):
        report.add(where, "this truss would fold or slide: some part is not held by triangles")


def truss_stands(joints: dict, bars: list, pin: str, roller: str) -> bool:
    """Whether every joint's balance has one answer: Gauss with the largest pivot."""
    row = {i: 2 * n for n, i in enumerate(joints)}
    size = 2 * len(joints)
    m = [[0.0] * size for _ in range(size)]
    for k, (a, b) in enumerate(bars):
        dx, dy = joints[b][0] - joints[a][0], joints[b][1] - joints[a][1]
        long = math.hypot(dx, dy) or 1
        for joint, sign in ((a, 1), (b, -1)):
            m[row[joint]][k], m[row[joint] + 1][k] = sign * dx / long, sign * dy / long
    m[row[pin]][size - 3] = m[row[pin] + 1][size - 2] = m[row[roller] + 1][size - 1] = 1
    for c in range(size):
        best = max(range(c, size), key=lambda r: abs(m[r][c]))
        if abs(m[best][c]) < 1e-6:
            return False
        m[c], m[best] = m[best], m[c]
        for r in range(c + 1, size):
            f = m[r][c] / m[c][c]
            m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return True


def check_network(params: dict, where: str, report: Report):
    """Every link joins two real places, and every box can be read and tapped (sizes as in src/widgets/network-math.ts)."""
    places = {p["id"]: p for p in params["places"]}
    if len(places) < len(params["places"]):
        report.add(where, "place ids repeat")
    ends = [(link["from"], link["to"]) for link in params["links"]]
    if missing := sorted({e for pair in [*ends, (params["from"], params["to"])] for e in pair} - set(places)):
        report.add(where, f"no such place: {missing}")
        return
    if params["from"] == params["to"] or any(a == b for a, b in ends):
        report.add(where, "from and to must be two different places")
    if len({frozenset(pair) for pair in ends}) < len(ends):
        report.add(where, "two links join the same places")
    if len({"cost" in link for link in params["links"]}) > 1:
        report.add(where, "give a cost on every link or on none")
    half = {i: (max(34, len(p["name"]) * CHAR + 12) / 2, 15) for i, p in places.items()}
    at = {i: p["at"] for i, p in places.items()}
    for i in places:
        if any(at[i][k] - half[i][k] < 0 or at[i][k] + half[i][k] > (DRAW_WIDTH, params["height"])[k] for k in (0, 1)):
            report.add(where, f"the box of {i!r} leaves the picture: it is {2 * half[i][0]:.0f} by 30 around ({at[i][0]:g}, {at[i][1]:g})")
        for j in places:
            if i < j and all(abs(at[i][k] - at[j][k]) < half[i][k] + half[j][k] + 8 for k in (0, 1)):
                report.add(where, f"the boxes of {i!r} and {j!r} are closer than 8")
        for a, b in ends:
            if i not in (a, b) and crosses(at[a], at[b], at[i], half[i]):
                report.add(where, f"the link from {a!r} to {b!r} runs behind {i!r}, which looks like a stop on the way")
    reached, more = set(), {params["from"]}
    while more:
        reached |= more
        more = {e for pair in ends if reached & set(pair) for e in pair} - reached
    if set(places) - reached:
        report.add(where, f"nothing leads to {sorted(set(places) - reached)}")


# The box-diagram's geometry, as in src/widgets/box-diagram-math.ts (a test compares the two).
BOX_W, BOX_H, GAP_X, GAP_Y, WORD, LINES = 88, 56, 24, 30, 12, 3


def crosses(a: tuple[float, float], b: tuple[float, float], centre: tuple[float, float], halves: tuple[float, float] = (BOX_W / 2, BOX_H / 2)) -> bool:
    """Whether the segment a to b passes through the box around `centre` (touching counts)."""
    low, high = 0.0, 1.0
    for start, end, middle, half in ((a[0], b[0], centre[0], halves[0]), (a[1], b[1], centre[1], halves[1])):
        delta = end - start
        if delta == 0:
            if abs(start - middle) > half:
                return False
            continue
        t0, t1 = sorted(((middle - half - start) / delta, (middle + half - start) / delta))
        low, high = max(low, t0), min(high, t1)
    return low <= high


def wrapped_lines(name: str) -> int:
    lines, used = 0, WORD
    for word in name.split():
        if lines and used + 1 + len(word) <= WORD:
            used += 1 + len(word)
        else:
            lines, used = lines + 1, len(word)
    return lines


def check_box_diagram(params: dict, where: str, report: Report):
    """What the schema cannot say: names fit, boxes have their own cells, arrows join two parts
    without running through a third, and the steps follow the arrows."""
    centres: dict[str, tuple[float, float]] = {}
    for part in params["parts"]:
        if part["id"] in centres:
            report.add(where, f"part id {part['id']!r} repeats")
        centre = (part["col"] * (BOX_W + GAP_X), part["row"] * (BOX_H + GAP_Y))
        if centre in centres.values():
            report.add(where, f"part {part['id']!r} is in a cell that is taken (column {part['col']}, row {part['row']})")
        centres[part["id"]] = centre
        if any(len(word) > WORD for word in part["name"].split()) or wrapped_lines(part["name"]) > LINES:
            report.add(where, f"the name {part['name']!r} does not fit its box ({LINES} lines of {WORD} characters)")
    joined: set[tuple[str, str]] = set()
    for arrow in params["arrows"]:
        ends = (arrow["from"], arrow["to"])
        name = f"the arrow {ends[0]} -> {ends[1]}"
        unknown = [end for end in ends if end not in centres]
        if unknown:
            report.add(where, f"{name} names {unknown[0]!r}, which is not a part")
            continue
        if ends[0] == ends[1]:
            report.add(where, f"{name} goes nowhere")
            continue
        if ends in joined:
            report.add(where, f"{name} repeats")
        joined.add(ends)
        for other, centre in centres.items():
            if other not in ends and crosses(centres[ends[0]], centres[ends[1]], centre):
                report.add(where, f"{name} runs through {other!r}; move a box")
    before = None
    for i, step in enumerate(params.get("steps", [])):
        if step["part"] not in centres:
            report.add(where, f"steps/{i} names {step['part']!r}, which is not a part")
        elif before in centres and before != step["part"] and (before, step["part"]) not in joined:
            report.add(where, f"steps/{i} goes from {before!r} to {step['part']!r}, but no arrow does")
        before = step["part"]


def check_answer(block: dict, data: dict, where: str, report: Report):
    answer = block["answer"]
    vars = answer.get("vars", [])
    accept = answer.get("accept", [])
    names = [f["name"] for f in answer["fields"]]
    if len(set(names)) != len(names):
        report.add(where, "field names repeat")
    try:
        key = shape_key(answer, vars)
    except ExprError as error:
        report.add(where, f"a key does not parse: {error}")
        return
    try:
        computed = conform(parse_verify(answer["verify"], vars, data), key)
    except ExprError as error:
        report.add(where, f"verify {answer['verify']!r}: {error}")
        return
    except Exception as error:  # sympy raising on a bad combination (shape mismatch etc.)
        report.add(where, f"verify {answer['verify']!r} fails in sympy: {type(error).__name__}: {error}")
        return
    if not matches(key, computed, accept):
        shown = list(computed) if isinstance(computed, sp.MatrixBase) else computed
        report.add(where, f"the key does not match verify: sympy gives {shown}")

    field_keys = {f["name"]: parse_key(f["key"], vars) for f in answer["fields"]}
    for i, slip in enumerate(answer.get("slips", [])):
        if slip["detect"] == "known":
            for name, wrong in slip["when"].items():
                if name not in field_keys:
                    report.add(where, f"slip {i} names a field {name!r} that does not exist")
                    continue
                try:
                    value = parse_key(wrong, vars)
                except ExprError as error:
                    report.add(where, f"slip {i} value {wrong!r}: {error}")
                    continue
                right = field_keys[name]
                if is_zero(value - right) or ("negated" in accept and is_zero(value + right)):
                    report.add(where, f"slip {i} lists a right answer for {name} as a slip")
        elif slip["detect"] in ("symmetric", "transpose") and "matrix" not in answer:
            report.add(where, f"the {slip['detect']} slip needs a matrix answer")

    # Hints are a ladder towards the answer; the first two must not state it.
    givers = set()
    for f in answer["fields"]:
        plain = normalise(f["key"], False).replace(" ", "")
        if len(plain) >= 3 or "/" in plain:
            givers.add(plain)
        decimal = decimal_form(field_keys[f["name"]])
        if decimal:
            givers.add(decimal)
    for i, hint in enumerate(block["hints"][:2]):
        squashed = normalise(hint, True).replace(" ", "")
        for giver in givers:
            if re.search(rf"(?<![\d.]){re.escape(giver)}(?![\d.])", squashed):
                report.add(where, f"hint {i + 1} gives away the key {giver!r}; only the third hint may get close")


def check_choice(block: dict, where: str, report: Report):
    """Exactly one right option (or at least one when `multiple`), at least one wrong, texts distinct."""
    options = block["options"]
    ids = [o["id"] for o in options]
    if len(set(ids)) != len(ids):
        report.add(where, "option ids repeat")
    texts = [" ".join(o["text"].split()) for o in options]
    if len(set(texts)) != len(texts):
        report.add(where, "two options have the same text")
    right = sum(1 for o in options if o["correct"])
    if block.get("multiple"):
        if right < 1:
            report.add(where, "a multiple-choice question needs at least one correct option")
    elif right != 1:
        report.add(where, f"a single-answer question needs exactly one correct option (has {right}); set multiple for more")
    if right == len(options):
        report.add(where, "at least one option must be incorrect")
    check_picked_parts(block, where, report)


TAP_ROOM = 24  # units across, about as many pixels on a phone: smaller is hard to hit


def check_picked_parts(block: dict, where: str, report: Report):
    """A question answered by tapping its drawing: every option a part of it, and every part an option."""
    named = [o["part"] for o in block["options"] if "part" in o]
    if not named:
        return
    widget = block.get("widget", {})
    if len(named) < len(block["options"]) or len(set(named)) < len(named):
        report.add(where, "to answer on the picture, every option needs a `part` of its own")
    elif widget.get("name") != "drawing" or "frames" in widget.get("params", {}):
        report.add(where, "options with a `part` need a `drawing` without `frames` as the screen's widget")
    elif set(named) != (parts := {p["id"] for p in widget["params"].get("parts", [])}):
        report.add(where, f"the options are the parts {sorted(named)}, but the drawing has {sorted(parts)}: they must be the same")
    else:
        things = widget["params"]["shapes"]
        for part in named:
            faces = [f for s in things if s.get("part") == part and s["kind"] != "line" for f in shape_outlines(s)]
            wide = [min(max(p[i] for p in f) - min(p[i] for p in f) for i in (0, 1)) for f in faces]
            if max(wide, default=0) < TAP_ROOM and not any(l.get("part") == part for l in widget["params"].get("labels", [])):
                report.add(where, f"the part {part!r} is too small to tap: give it a shape at least {TAP_ROOM} by {TAP_ROOM}, or a label")


def check_sort(block: dict, where: str, report: Report):
    """Every item in a real group, every group used, texts distinct."""
    groups, items = [g["id"] for g in block["groups"]], block["items"]
    for what, names in (("group ids", groups), ("group names", [g["name"] for g in block["groups"]]), ("item ids", [i["id"] for i in items]),
                        ("item texts", [" ".join(i["text"].split()) for i in items])):
        if len(set(names)) != len(names):
            report.add(where, f"{what} repeat")
    used = {i["group"] for i in items}
    if used - set(groups):
        report.add(where, f"no such group: {sorted(used - set(groups))}")
    if set(groups) - used:
        report.add(where, f"nothing belongs in {sorted(set(groups) - used)}: every group needs an item")


def check_order(block: dict, where: str, report: Report):
    """Fixed and say name real lines, at least three lines can move, texts distinct.

    One valid order is the author's responsibility (course-authoring.md): no rule here can tell
    that two lines could swap, which is why the texts are only checked to differ.
    """
    items = block["items"]
    ids = [i["id"] for i in items]
    if len(set(ids)) != len(ids):
        report.add(where, "item ids repeat")
    texts = [" ".join(i["text"].split()) for i in items]
    if len(set(texts)) != len(texts):
        report.add(where, "two lines have the same text")
    fixed = block.get("fixed", [])
    for name in fixed:
        if name not in ids:
            report.add(where, f"fixed names {name!r}, which is not an item")
    for name in block.get("say", {}):
        if name not in ids:
            report.add(where, f"say names {name!r}, which is not an item")
        elif name in fixed:
            report.add(where, f"say names {name!r}, which is fixed and can never be out of place")
    if len(set(fixed) & set(ids)) > len(ids) - 3:
        report.add(where, "at least three lines must be movable")


# The graph's formulas, as in src/widgets/graph-math.ts (a test compares the two).
GRAPH_FUNCTIONS = {"sin": (1, math.sin), "cos": (1, math.cos), "exp": (1, math.exp), "ln": (1, math.log),
                   "sqrt": (1, math.sqrt), "abs": (1, abs), "min": (2, min), "max": (2, max)}
GRAPH_W, GRAPH_H = 320 - 40 - 12, 210 - 24 - 38  # what the axes leave for the curves


def graph_formula(text: str, names):
    """A function of {name: number} for a formula; ValueError when it cannot be read."""
    tokens = re.findall(r"\d+\.?\d*|\.\d+|[A-Za-z]+|[-+*/^(),]|\S", text)
    tokens.append("")

    def eat(token):
        if tokens[0] != token:
            raise ValueError(f"expected {token!r} in {text!r}, found {tokens[0] or 'the end'!r}")
        tokens.pop(0)

    def binary(part, signs):
        def read():
            left = part()
            while tokens[0] in signs:
                a, f = left, signs[tokens.pop(0)]
                b = part()
                left = lambda env, a=a, b=b, f=f: f(a(env), b(env))
            return left
        return read

    def signed():
        if tokens[0] != "-":
            return power()
        tokens.pop(0)
        a = signed()
        return lambda env: -a(env)

    def power():
        a = atom()
        if tokens[0] != "^":
            return a
        tokens.pop(0)
        b = signed()
        return lambda env: math.pow(a(env), b(env))

    def atom():
        token = tokens.pop(0) if tokens[0] else ""
        if re.match(r"\.?\d", token):
            return lambda env: float(token)
        if token == "(":
            inside = total()
            eat(")")
            return inside
        if token == "pi":
            return lambda env: math.pi
        if token in GRAPH_FUNCTIONS:
            count, f = GRAPH_FUNCTIONS[token]
            eat("(")
            args = [total()]
            while len(args) < count:
                eat(",")
                args.append(total())
            eat(")")
            return lambda env: f(*(a(env) for a in args))
        if token in names:
            return lambda env: env[token]
        raise ValueError(f"{token or 'the end'!r} means nothing in {text!r}")

    total = binary(binary(signed, {"*": lambda a, b: a * b, "/": lambda a, b: a / b}), {"+": lambda a, b: a + b, "-": lambda a, b: a - b})
    whole = total()
    if tokens != [""]:
        raise ValueError(f"{tokens[0]!r} is not expected in {text!r}")
    return whole


def check_graph(params: dict, at: str, report: Report):
    """What the schema cannot say: ranges the right way round, formulas that can be read and worked out
    for every place of the sliders, curves that are in the picture, words that fit."""
    x, y, sliders, trace = params["x"], params["y"], params.get("sliders", []), params.get("trace")
    for name, axis in (("x", x), ("y", y)):
        if axis["min"] >= axis["max"]:
            return report.add(at, f"{name}: min must be below max")
    for s in sliders + ([{"id": "trace", "min": x["min"], "max": x["max"], **trace}] if trace else []):
        if not s["min"] <= s["start"] <= s["max"] or s["step"] > (s["max"] - s["min"]) / 2:
            return report.add(at, f"slider {s['id']}: start must lie from min to max, with a step of at most half that range")
    if "powers" in y:
        if trace and ("yUnit" in trace or "yPlaces" in trace):
            report.add(at, "y.powers gives the values their unit: leave yUnit and yPlaces out of trace")
        if not 2 <= y["max"] - y["min"] <= 40:
            report.add(at, "y.powers: min and max are powers of ten, 2 to 40 apart")
    ids = [s["id"] for s in sliders]
    names = [c["name"] for c in params["curves"]]
    for what, those in (("slider letters", ids), ("curve names", names)):
        if len(set(those)) < len(those):
            report.add(at, f"{what} must differ")
    places = [{s["id"]: s["start"] for s in sliders}]
    places += [dict(zip(ids, values)) for values in itertools.product(*((s["min"], s["start"], s["max"]) for s in sliders))]
    across = [x["min"] + (x["max"] - x["min"]) * i / 60 for i in range(61)]

    def work(formula, env):
        try:
            value = formula(env)
            return value if math.isfinite(value) else None
        except (ArithmeticError, ValueError):
            return None

    used = set()
    for curve in params["curves"]:
        where = f"curve {curve['name']!r}"
        if "points" in curve:
            xs = [p[0] for p in curve["points"]]
            if any(b <= a for a, b in zip(xs, xs[1:])):
                report.add(at, f"{where}: x must go up from point to point")
            if any(not (x["min"] <= px <= x["max"] and y["min"] <= py <= y["max"]) for px, py in curve["points"]):
                report.add(at, f"{where}: a point is outside the axes")
            continue
        try:
            formula = graph_formula(curve["y"], ids + ["x"])
        except ValueError as error:
            report.add(at, f"{where}: {error}")
            continue
        used |= set(re.findall(r"[A-Za-z]+", curve["y"]))
        for env in places:
            values = [work(formula, {**env, "x": v}) for v in across]
            seen = sum(v is not None and y["min"] <= v <= y["max"] for v in values)
            if seen < (len(across) // 2 if env == places[0] else 2):
                report.add(at, f"{where}: {'less than half of it' if env == places[0] else 'next to nothing of it'} is inside the axes"
                               + (f" when {', '.join(f'{k} = {v:g}' for k, v in env.items())}" if env else ""))
                break
    for r in params.get("readouts", []):
        try:
            formula = graph_formula(r["value"], ids + (["x"] if trace else []))
        except ValueError as error:
            report.add(at, f"read-out {r['label']!r}: {error}")
            continue
        used |= set(re.findall(r"[A-Za-z]+", r["value"]))
        if any(work(formula, {**env, "x": v}) is None for env in places for v in (across if trace else [0])):
            report.add(at, f"read-out {r['label']!r}: it has no value for some places of the sliders")
    for unused in [i for i in ids if i not in used]:
        report.add(at, f"slider {unused}: no formula uses it")
    boxes = []
    for mark in params.get("marks", []):
        w = len(mark["text"]) * CHAR
        px = (mark["at"][0] - x["min"]) / (x["max"] - x["min"]) * GRAPH_W - {"start": 0, "end": w}.get(mark.get("align"), w / 2)
        py = (y["max"] - mark["at"][1]) / (y["max"] - y["min"]) * GRAPH_H
        if px < -2 or px + w > GRAPH_W + 8 or not 6 <= py <= GRAPH_H - 4:
            report.add(at, f"mark {mark['text']!r} does not fit inside the axes there")
        if any(px < bx + bw and bx < px + w and abs(py - by) < LINE for bx, by, bw in boxes):
            report.add(at, f"mark {mark['text']!r} overlaps another")
        boxes.append((px, py, w))


# The drawing's geometry, as in src/widgets/drawing-math.ts (a test compares the two).
DRAW_WIDTH, CHAR, LINE, SLANT = 320, 6.6, 14, 0.5
Point = tuple[float, float]


def smooth(points: list[Point], closed: bool, pieces: int = 8) -> list[Point]:
    """The curve the app draws through the points (Catmull-Rom), as short straight pieces."""
    n = len(points)
    at = (lambda i: points[i % n]) if closed else (lambda i: points[min(max(i, 0), n - 1)])
    out = [points[0]]
    for i in range(n if closed else n - 1):
        a, b, c, d = at(i - 1), at(i), at(i + 1), at(i + 2)
        near = [b[k] + (c[k] - a[k]) / 6 for k in (0, 1)]
        far = [c[k] - (d[k] - b[k]) / 6 for k in (0, 1)]
        for j in range(1, pieces + 1):
            t = j / pieces
            u = 1 - t
            out.append(tuple(u**3 * b[k] + 3 * u * u * t * near[k] + 3 * u * t * t * far[k] + t**3 * c[k] for k in (0, 1)))
    return out


def shape_outlines(shape: dict) -> list[list[Point]]:
    """The closed outlines a shape is made of (a block has three faces), or a line's own points; for every copy."""
    kind = shape["kind"]
    if kind == "rect":
        x, y, w, h = (shape[k] for k in "xywh")
        faces = [[(x, y), (x + w, y), (x + w, y + h), (x, y + h)]]
    elif kind == "block":
        w, h, z, d = shape["w"], shape["h"], shape.get("z", 0) * SLANT, shape["d"] * SLANT
        x, y = shape["x"] + z, shape["y"] - z
        faces = [[(x, y), (x + w, y), (x + w, y + h), (x, y + h)],
                 [(x, y), (x + d, y - d), (x + w + d, y - d), (x + w, y)],
                 [(x + w, y), (x + w + d, y - d), (x + w + d, y + h - d), (x + w, y + h)]]
    elif kind == "ellipse":
        turns = [2 * math.pi * i / 32 for i in range(32)]
        faces = [[(shape["cx"] + shape["rx"] * math.cos(t), shape["cy"] + shape["ry"] * math.sin(t)) for t in turns]]
    else:
        points = [tuple(p) for p in shape["points"]]
        faces = [smooth(points, kind == "polygon") if shape.get("curve") else points]
    again = shape.get("repeat", {})
    steps = [(c * again.get("dx", 0), r * again.get("dy", 0)) for r in range(again.get("rows", 1)) for c in range(again.get("cols", 1))]
    return [[(x + dx, y + dy) for x, y in face] for dx, dy in steps for face in faces]


def inside(p: Point, outline: list[Point]) -> bool:
    odd = False
    for (x0, y0), (x1, y1) in zip(outline, outline[1:] + outline[:1]):
        if (y0 > p[1]) != (y1 > p[1]) and p[0] < x0 + (p[1] - y0) * (x1 - x0) / (y1 - y0):
            odd = not odd
    return odd


def segments(outline: list[Point], closed: bool):
    return zip(outline, outline[1:] + outline[:1]) if closed else zip(outline, outline[1:])


def distance(p: Point, a: Point, b: Point) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def cuts(a: Point, b: Point, box: tuple[float, float, float, float]) -> bool:
    """Whether the segment a to b passes through the box (left, top, right, bottom)."""
    return crosses(a, b, ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), ((box[2] - box[0]) / 2, (box[3] - box[1]) / 2))


def moved(thing: dict, t: float) -> dict:
    """A shape or label with the slider at `t`, 0 to 1, as in src/widgets/drawing-math.ts."""
    if "stops" not in thing:
        return thing
    mix = lambda a, b, s: [mix(p, q, s) for p, q in zip(a, b)] if isinstance(a, list) else a + (b - a) * s  # noqa: E731
    stops = [{}, *thing["stops"]]
    place = t * (len(stops) - 1)
    i = min(int(place), len(stops) - 2)
    return {**thing, **{key: mix(stops[i].get(key, thing[key]), stops[i + 1].get(key, thing[key]), place - i)
                        for key in {k for s in thing["stops"] for k in s}}}


def check_drawing(params: dict, where: str, report: Report):
    """Look at a drawing for the writer, who cannot; one with a slider, at places all along it."""
    things = [*((f"shapes/{i} ({s['kind']})", s) for i, s in enumerate(params["shapes"])), *((f"label {t['text']!r}", t) for t in params.get("labels", []))]
    moving = [(name, t) for name, t in things if "stops" in t]
    if "slide" not in params:
        if moving:
            report.add(where, f"{moving[0][0]} has stops, but there is no `slide` to move it")
            return
        if "traces" in params:
            report.add(where, "`traces` follow a slider: give the drawing a `slide`")
        return check_still(params, where, report)
    before = len(report.errors)
    if "frames" in params:
        report.add(where, "a drawing has `frames` or a `slide`, not both")
    if not moving:
        report.add(where, "nothing has `stops`, so the slider moves nothing")
    if params["slide"]["from"] == params["slide"]["to"]:
        report.add(where, "slide: from and to are the same number")
    else:
        check_traces(params, where, report)
    for name, thing in moving:
        for key in sorted({k for s in thing["stops"] for k in s}):
            if key not in thing:
                report.add(where, f"{name}: a stop gives {key!r}, which it does not have at the start")
            elif key == "points" and any(len(s.get(key, thing[key])) != len(thing[key]) for s in thing["stops"]):
                report.add(where, f"{name}: every stop must give {len(thing[key])} points, as at the start")
    if len(report.errors) > before:
        return
    most = max(len(t["stops"]) for _, t in moving)
    places = sorted({i / 4 for i in range(5)} | {i / most for i in range(most + 1)})
    hidden, told = [], set()
    for t in places:
        still, covered = Report(), set()
        check_still({**params, "shapes": [moved(s, t) for s in params["shapes"]], "labels": [moved(l, t) for l in params.get("labels", [])]},
                    where, still, covered)
        hidden.append(covered)
        for error in still.errors:
            said = error[len(where) + 2:]
            if (gist := re.sub(r"[\d.-]+|\(.*?\)", "", said)) not in told:  # the same trouble all along the way is told once
                told.add(gist)
                report.add(where, f"with the slider at {t:.0%}: {said}")
    for name in sorted(set.intersection(*hidden)):
        report.add(where, f"{name} cannot be seen at any place of the slider: later shapes cover it")


def check_traces(params: dict, where: str, report: Report):
    """The strips under a moving drawing: every curve runs the slider's whole way, forwards, inside its strip."""
    start, end = params["slide"]["from"], params["slide"]["to"]
    names = [c["name"] for strip in params.get("traces", []) for c in strip["curves"]]
    for name in sorted({n for n in names if names.count(n) > 1}):
        report.add(where, f"trace {name!r}: two curves have this name")
    for strip in params.get("traces", []):
        if strip["min"] >= strip["max"]:
            report.add(where, f"strip {strip['name']!r}: min must be below max")
            continue
        for curve in strip["curves"]:
            along = [(x - start) / (end - start) for x, _ in curve["points"]]
            if any(b <= a for a, b in zip(along, along[1:])):
                report.add(where, f"trace {curve['name']!r}: its points must go one way along the slider, from {start:g} to {end:g}")
            elif abs(along[0]) > 1e-6 or abs(along[-1] - 1) > 1e-6:
                report.add(where, f"trace {curve['name']!r}: it must run from {start:g} to {end:g}, the slider's ends")
            for x, y in curve["points"]:
                if not strip["min"] <= y <= strip["max"]:
                    report.add(where, f"trace {curve['name']!r} leaves its strip at {x:g}: {y:g} is not from {strip['min']:g} to {strip['max']:g}")
                    break


def check_still(params: dict, where: str, report: Report, covered: set[str] | None = None):
    """The writer cannot see the drawing, so this looks for it: everything in the picture, nothing
    wholly covered, words that can be read, and lines from labels that end on something. With
    `covered`, the names of what is wholly covered go there: it may show at another place of the slider."""
    height, frames = params["height"], len(params.get("frames", [])) or 1
    shapes, labels, parts = params["shapes"], params.get("labels", []), [p["id"] for p in params.get("parts", [])]
    for name in sorted({p for p in parts if parts.count(p) > 1}):
        report.add(where, f"part id {name!r} repeats")
    seen_in = lambda thing: set(thing.get("in", range(1, frames + 1)))  # noqa: E731
    names = [f"shapes/{i} ({s['kind']})" for i, s in enumerate(shapes)]
    for name, thing in [*zip(names, shapes), *((f"label {t['text']!r}", t) for t in labels)]:
        if "part" in thing and thing["part"] not in parts:
            report.add(where, f"{name} names the part {thing['part']!r}, which is not in parts")
        if "in" in thing and ("frames" not in params or max(thing["in"]) > frames):
            report.add(where, f"{name} is in frame {max(thing['in'])}, which does not exist")
            return
    for part in parts:
        if not any(t.get("part") == part for t in shapes + labels):
            report.add(where, f"no shape or label belongs to the part {part!r}")
    if "frames" in params:
        shown = [[i for i, t in enumerate(shapes + labels) if f in seen_in(t)] for f in range(1, frames + 1)]
        for f in range(1, frames):
            if shown[f] == shown[f - 1]:
                report.add(where, f"frames {f} and {f + 1} show the same picture (use `in`)")

    outlines = [shape_outlines(s) for s in shapes]
    for name, faces in zip(names, outlines):
        xs, ys = [x for face in faces for x, _ in face], [y for face in faces for _, y in face]
        if min(xs) < -0.5 or min(ys) < -0.5 or max(xs) > DRAW_WIDTH + 0.5 or max(ys) > height + 0.5:
            report.add(where, f"{name} leaves the picture: it spans x {min(xs):.0f} to {max(xs):.0f} and y {min(ys):.0f} to "
                              f"{max(ys):.0f}, and the picture is {DRAW_WIDTH} by {height}")

    def on_top(p: Point, frame: int) -> int | None:
        """The filled shape seen at a point."""
        for i in range(len(shapes) - 1, -1, -1):
            if shapes[i]["kind"] != "line" and shapes[i]["tone"] != "none" and frame in seen_in(shapes[i]) and any(inside(p, o) for o in outlines[i]):
                return i
        return None

    for i, shape in enumerate(shapes):
        if shape["kind"] == "line" or shape["tone"] == "none":
            continue
        spots = []
        for face in outlines[i][:9]:
            x0, y0, x1, y1 = min(x for x, _ in face), min(y for _, y in face), max(x for x, _ in face), max(y for _, y in face)
            spots += [p for a in range(8) for b in range(8) if inside(p := (x0 + (a + 0.5) * (x1 - x0) / 8, y0 + (b + 0.5) * (y1 - y0) / 8), face)]
        if spots and not any(on_top(p, f) == i for f in seen_in(shape) for p in spots):
            if covered is not None:
                covered.add(names[i])
                continue
            report.add(where, f"{names[i]} cannot be seen: later shapes cover it. Move it later in the list, or drop it")

    boxes = []
    for label in labels:
        lines = label["text"].split("\n")
        w, h = max(map(len, lines)) * CHAR, len(lines) * LINE
        left = label["at"][0] - {"start": 0, "middle": w / 2, "end": w}[label.get("align", "middle")]
        boxes.append((left, label["at"][1] - h / 2, left + w, label["at"][1] + h / 2))
        if len(lines) > 3:
            report.add(where, f"label {label['text']!r} has more than three lines")
    for i, (label, box) in enumerate(zip(labels, boxes)):
        name = f"label {label['text']!r}"
        room = f"(it takes x {box[0]:.0f} to {box[2]:.0f}, y {box[1]:.0f} to {box[3]:.0f})"
        if box[0] < 0 or box[1] < 0 or box[2] > DRAW_WIDTH or box[3] > height:
            report.add(where, f"{name} leaves the picture {room}")
            continue
        for j in range(i):
            other = boxes[j]
            if seen_in(label) & seen_in(labels[j]) and box[0] < other[2] and other[0] < box[2] and box[1] < other[3] and other[1] < box[3]:
                report.add(where, f"{name} and label {labels[j]['text']!r} overlap {room}")
        inner = (box[0] + 1, box[1] + 2, box[2] - 1, box[3] - 2)
        grid = [(inner[0] + a * (inner[2] - inner[0]) / 12, inner[1] + b * (inner[3] - inner[1]) / 4) for a in range(13) for b in range(5)]
        for frame in sorted(seen_in(label)):
            under = {on_top(p, frame) for p in grid}
            if len(under) > 1:
                over = ", ".join(names[k] for k in sorted(k for k in under if k is not None))
                report.add(where, f"{name} lies across an edge of {over} {room}; put it wholly inside or outside, with `to` if it is outside")
                break
            if (k := next(iter(under))) is not None and shapes[k].get("strong"):
                report.add(where, f"{name} sits on {names[k]}, which is strong: it cannot be read there")
                break
        lined = [(names[k], shapes[k], a, b) for k, s in enumerate(shapes) if s["kind"] == "line" or s["tone"] == "none"
                 for o in outlines[k] for a, b in segments(o, s["kind"] != "line")]
        for other, placed in zip(labels, boxes):
            if other is not label and "to" in other:
                x, y = other["to"]
                lined.append((f"the line from label {other['text']!r}", other, (min(max(x, placed[0]), placed[2]), min(max(y, placed[1]), placed[3])), (x, y)))
        struck = next((n for n, thing, a, b in lined if seen_in(thing) & seen_in(label) and cuts(a, b, inner)), None)
        if struck:
            report.add(where, f"{struck} runs through {name} {room}")
        if "to" in label:
            to = tuple(label["to"])
            for frame in sorted(seen_in(label)):
                hit = on_top(to, frame) is not None or any(
                    distance(to, a, b) <= 3 for k, s in enumerate(shapes) if frame in seen_in(s) for o in outlines[k] for a, b in segments(o, s["kind"] != "line"))
                if not hit:
                    report.add(where, f"{name} points at ({to[0]:g}, {to[1]:g}), where nothing is drawn")
                    break
        # A label that belongs to a part names it: it sits on that part, or its line ends there.
        spot, verb = (tuple(label["to"]), "points at") if "to" in label else (((box[0] + box[2]) / 2, (box[1] + box[3]) / 2), "sits on")
        for frame in sorted(seen_in(label)) if "part" in label else ():
            own = [k for k, s in enumerate(shapes) if s.get("part") == label["part"] and frame in seen_in(s)]
            if not own or ("to" not in label and all(shapes[k]["kind"] == "line" for k in own)):
                continue
            hit = on_top(spot, frame)
            if hit not in own and not any(distance(spot, a, b) <= 3 for k in own for o in outlines[k] for a, b in segments(o, shapes[k]["kind"] != "line")):
                report.add(where, f"{name} is for the part {label['part']!r}, but it {verb} {names[hit] if hit is not None else 'nothing'} at "
                                  f"({spot[0]:g}, {spot[1]:g})")
                break


QUIZ_TYPES = ("choice", "order", "sort")


FACT_LESSON_SCREENS = 5


def check_lesson_shape(lesson: dict, where: str, report: Report, by_facts: bool = False):
    """A maths lesson still teaches through steps: quizzes support the worked problems, never replace
    them. A lesson in a subject that rests on facts is short, and ends on something to work out."""
    blocks = lesson["blocks"]
    if by_facts:
        if len(blocks) > FACT_LESSON_SCREENS:
            report.add(where, f"{len(blocks)} screens; a lesson in this subject has at most {FACT_LESSON_SCREENS}")
        if blocks[-1]["type"] == "text":
            report.add(where, "the last screen must be something to work out, not a text screen")
        return
    if not any(b["type"] == "step" for b in blocks):
        report.add(where, "a lesson needs at least one step")
    quizzes = sum(1 for b in blocks if b["type"] in QUIZ_TYPES)
    if quizzes * 2 > len(blocks):
        report.add(where, f"at most half the screens may be choice, order or sort ({quizzes} of {len(blocks)})")


def check_lesson(lesson: dict, where: str, lesson_ids: set[str], node_ids: set[str], widget_validators: dict, report: Report, by_facts: bool = False):
    try:
        data = {name: to_sympy(value) for name, value in lesson.get("data", {}).items()}
    except ExprError as error:
        report.add(where, f"data: {error}")
        return
    clash = set(data) & set(FUNCTIONS)
    if clash:
        report.add(where, f"data names clash with functions: {sorted(clash)}")
    seen = set()
    for i, block in enumerate(lesson["blocks"]):
        at = f"{where} block {i} ({block['id']})"
        if block["id"] in seen:
            report.add(at, "block id repeats")
        seen.add(block["id"])
        for name, text in markdown_strings(block):
            check_markdown(text, f"{at} {name}", lesson_ids, node_ids, report)
        for key in ("widget",):
            if key in block:
                check_widget(block[key], f"{at} widget", widget_validators, report)
        if "check" in block and "widget" in block["check"]:
            check_widget(block["check"]["widget"], f"{at} check widget", widget_validators, report)
        if block["type"] == "step":
            check_answer(block, data, at, report)
        elif block["type"] == "choice":
            check_choice(block, at, report)
        elif block["type"] == "order":
            check_order(block, at, report)
        elif block["type"] == "sort":
            check_sort(block, at, report)
    check_lesson_shape(lesson, where, report, by_facts)
    if "sideQuest" in lesson:
        check_markdown(lesson["sideQuest"]["body"], f"{where} sideQuest", lesson_ids, node_ids, report)


def check_cheatsheet(sheet: dict, where: str, lesson_ids: set[str], node_ids: set[str], report: Report):
    """Ids unique, `lesson` one of the course's, and the Markdown as safe as a lesson's."""
    seen: set[str] = set()
    for section in sheet["sections"]:
        for item in section["items"]:
            at = f"{where} item {item['id']!r}"
            if item["id"] in seen:
                report.add(at, "item id repeats")
            seen.add(item["id"])
            if "lesson" in item and item["lesson"] not in lesson_ids:
                report.add(at, f"lesson {item['lesson']!r} is not a lesson of this course")
            for key in ("formula", "when", "cue"):
                if key in item:
                    check_markdown(item[key], f"{at} {key}", lesson_ids, node_ids, report)


# Wording that is only true for a while: the screen, or the claim, that uses it needs a dated fact.
TIMELY = re.compile(r"\b(newest|latest|currently|today'?s?|nowadays|recent(?:ly)?|at the moment|right now|so far|this year|state[- ]of[- ]the[- ]art)\b", re.I)
# A chat is not a source, and a page only one person can open is no use to a reader (or to a checker).
NOT_SOURCES = ("claude.ai", "chatgpt.com", "chat.openai.com", "gemini.google.com", "copilot.microsoft.com", "ts.net", "local", "internal")


def public_page(url: str) -> bool:
    host = (urlsplit(url).hostname or "").rstrip(".")
    if ":" in host or "." not in host or re.fullmatch(r"[\d.]+", host):
        return False
    return not any(host == name or host.endswith("." + name) for name in NOT_SOURCES)


def texts_of(value) -> list[str]:
    """Every string a screen holds, the words inside a widget included; ids and names of things left out."""
    if isinstance(value, str):
        return [value]
    if isinstance(value, list):
        return [text for item in value for text in texts_of(item)]
    if isinstance(value, dict):
        return [text for key, item in value.items() if key not in ("id", "type") for text in texts_of(item)]
    return []


def check_date(text: str, at: str, name: str, today: datetime.date, report: Report):
    """`text` is YYYY, YYYY-MM or YYYY-MM-DD: a real date, not in the future."""
    try:
        start = datetime.date.fromisoformat(text + "-01-01"[len(text) - 4:])
    except ValueError:
        report.add(at, f"{name} {text!r} is not a real date")
        return
    if start > today:
        report.add(at, f"{name} {text} is in the future")


def check_facts(document: dict, where: str, lessons: dict[str, dict], report: Report, today: datetime.date | None = None):
    """What the schema cannot say about facts.json. Whether a page really backs its fact is for a
    reader; this makes sure that nothing in the course is without a fact, and no fact without a page."""
    today = today or datetime.date.today()
    sources: set[str] = set()
    for source in document["sources"]:
        at = f"{where} source {source['id']!r}"
        if source["id"] in sources:
            report.add(at, "source id repeats")
        sources.add(source["id"])
        if not public_page(source["url"]):
            report.add(at, f"{source['url']} is not a published page (a chat or a private address is not a source)")
        check_date(source["checked"], at, "checked", today, report)
    ids: set[str] = set()
    cited: set[str] = set()
    backed: set[tuple[str, str]] = set()
    dated: set[tuple[str, str]] = set()
    for fact in document["facts"]:
        at = f"{where} fact {fact['id']!r}"
        if fact["id"] in ids:
            report.add(at, "fact id repeats")
        ids.add(fact["id"])
        for source in fact["sources"]:
            if source not in sources:
                report.add(at, f"names the source {source!r}, which is not listed")
            cited.add(source)
        if "asOf" in fact:
            check_date(fact["asOf"], at, "asOf", today, report)
        elif word := TIMELY.search(fact["claim"]):
            report.add(at, f"says {word.group()!r}, so it goes out of date: give it asOf")
        for use in fact["used"]:
            screens = {b["id"] for b in lessons.get(use["lesson"], {"blocks": []})["blocks"]}
            if use["lesson"] not in lessons:
                report.add(at, f"used names {use['lesson']!r}, which is not a lesson of this course")
                continue
            for screen in use["screens"]:
                if screen not in screens:
                    report.add(at, f"used names the screen {screen!r}, which {use['lesson']!r} does not have")
                backed.add((use["lesson"], screen))
                if "asOf" in fact:
                    dated.add((use["lesson"], screen))
    for source in sorted(sources - cited):
        report.add(f"{where} source {source!r}", "no fact uses it")
    for lesson_id, lesson in lessons.items():
        for block in lesson["blocks"]:
            here = (lesson_id, block["id"])
            at = f"{where}: {lesson_id}.json, screen {block['id']!r}"
            if here not in backed:
                report.add(at, "rests on no listed fact")
            word = next((m for m in map(TIMELY.search, texts_of(block)) if m), None)
            if word and here not in dated:
                report.add(at, f"says {word.group()!r}, but no fact with a date (asOf) backs it")


def check_tunnels(courses: list[tuple[str, dict]], report: Report):
    """Tunnels between the courses of one field: `to` is another course here, none repeats, and
    the `needs` links lead somewhere: following them never comes back to where it started."""
    ids = {course["id"] for _, course in courses}
    needs: dict[str, list[str]] = {}
    for where, course in courses:
        seen: set[str] = set()
        for i, tunnel in enumerate(course.get("tunnels", [])):
            at = f"{where}/course.json tunnels/{i}"
            if tunnel["to"] == course["id"]:
                report.add(at, "a course cannot have a tunnel to itself")
            elif tunnel["to"] not in ids:
                report.add(at, f"to {tunnel['to']!r} is not a course in this field")
            if tunnel["to"] in seen:
                report.add(at, f"a second tunnel to {tunnel['to']!r}")
            seen.add(tunnel["to"])
            if tunnel["kind"] == "needs" and tunnel["to"] in ids and tunnel["to"] != course["id"]:
                needs.setdefault(course["id"], []).append(tunnel["to"])
    # Depth-first over `needs`; a node met again while still on the path closes a loop.
    state: dict[str, int] = {}
    path: list[str] = []
    reported: set[str] = set()

    def visit(node: str):
        state[node] = 1
        path.append(node)
        for target in needs.get(node, []):
            if state.get(target) == 1:
                loop = path[path.index(target):] + [target]
                key = min(loop[:-1])
                if key not in reported:
                    reported.add(key)
                    report.add(f"course {node!r}", f"the `needs` tunnels form a loop: {' -> '.join(loop)}")
            elif target not in state:
                visit(target)
        path.pop()
        state[node] = 2

    for _, course in courses:
        if course["id"] not in state:
            visit(course["id"])


def map_ids(map_path: Path) -> set[str]:
    document = json.loads(map_path.read_text(encoding="utf-8"))
    ids = set()
    stack = [document["root"]]
    while stack:
        node = stack.pop()
        ids.add(node["id"])
        stack.extend(node.get("children", []))
    return ids


def load_subjects(schema_dir: Path) -> list[str]:
    """The subject ids in schema/subjects.json, in the app's order."""
    return [s["id"] for s in json.loads((schema_dir / "subjects.json").read_text(encoding="utf-8"))["subjects"]]


def fact_subjects(schema_dir: Path) -> set[str]:
    """The subjects whose courses must list their facts and sources."""
    return {s["id"] for s in json.loads((schema_dir / "subjects.json").read_text(encoding="utf-8"))["subjects"] if s.get("facts")}


def check_maps(public: Path, subjects: list[str], report: Report):
    """Every subject has its map, and no node id is on two maps: an address names only a node."""
    owner: dict[str, str] = {}
    for field in subjects:
        path = public / "content" / field / "map.json"
        if not path.exists():
            report.add(str(path), f"there is no map for {field!r}, which schema/subjects.json lists")
            continue
        document = json.loads(path.read_text(encoding="utf-8"))
        if document["id"] != field:
            report.add(str(path), f"id {document['id']!r} differs from its folder {field!r}")
        totals = {"nodes": 0, "leaves": 0, "topics": 0}
        stack = [document["root"]]
        while stack:
            node = stack.pop()
            children = node.get("children", [])
            totals["nodes"] += 1
            if not children:
                totals["leaves"] += 1
                totals["topics"] += len(node.get("items", []))
            stack.extend(children)
            if node["id"] in owner:
                report.add(str(path), f"node id {node['id']!r} is used twice" + (f" (also on the {owner[node['id']]} map)" if owner[node["id"]] != field else ""))
            owner[node["id"]] = field
        if document["totals"] != totals:
            report.add(str(path), f"totals say {document['totals']}, the nodes add up to {totals}")


def local_copy(content: Path, course_dir: Path) -> Path | None:
    """His changed copy of a course that is in git, if there is one: local-content/ beside content/, gitignored.

    The server on the PC writes it when he asks for a change to such a course (docs/ai-sessions.md
    section 13). A copy whose course is not in content/ is never looked at."""
    local = content.parent / "local-content" / course_dir.relative_to(content)
    return local if local.is_dir() else None


def broken_copies(content: Path, report: Report, editing: str | None) -> set[str]:
    """The changed copies with problems, but for the one being edited: they are left out and the
    repo's own version used, so that a stale copy never stops a build after the rules change."""
    broken = set()
    for error in report.errors:
        parts = error.replace(":", "/").split("/")
        if parts[0] == "local-content" and len(parts) > 3 and parts[3] != editing:
            broken.add(parts[3])
    return broken


def validate(content: Path, public: Path, schema_dir: Path, report: Report | None = None, skip: set[str] = frozenset()) -> tuple[Report, dict[str, list[tuple[Path, dict]]]]:
    """Check every course; return the report and, per field, the courses found."""
    report = report or Report()
    course_validator, lesson_validator, cheatsheet_validator, facts_validator, widget_validators = validators(schema_dir)
    found: dict[str, list[tuple[Path, dict]]] = {}
    course_ids: set[str] = set()
    subjects = load_subjects(schema_dir)
    needs_facts = fact_subjects(schema_dir)
    for courses_dir in sorted(content.glob("*/courses")):
        field = courses_dir.parent.name
        if field not in subjects:
            report.add(str(courses_dir), f"{field!r} is not a subject in schema/subjects.json")
            continue
        map_path = public / "content" / field / "map.json"
        if not map_path.exists():
            report.add(str(courses_dir), f"there is no map for {field!r} at {map_path}")
            continue
        nodes = map_ids(map_path)
        found[field] = []
        for course_dir in sorted(p for p in courses_dir.iterdir() if p.is_dir()):
            if course_dir.name not in skip:
                course_dir = local_copy(content, course_dir) or course_dir
            where = str(course_dir.relative_to(content.parent)) if content.parent in course_dir.parents else str(course_dir)
            course = load_json(course_dir / "course.json", report)
            if course is None or schema_errors(course_validator, course, f"{where}/course.json", report):
                continue
            if course["nodeId"] not in nodes:
                report.add(f"{where}/course.json", f"nodeId {course['nodeId']!r} is not a node of the {field} map")
            if course_dir.name != course["id"]:
                report.add(f"{where}/course.json", f"the folder must be named after the course id ({course['id']})")
            if course["id"] in course_ids:
                report.add(f"{where}/course.json", f"course id {course['id']!r} is used twice")
            course_ids.add(course["id"])
            lesson_ids = [entry["id"] for entry in course["lessons"]]
            if len(set(lesson_ids)) != len(lesson_ids):
                report.add(f"{where}/course.json", "a lesson id repeats")
            # The files that are not lessons.
            files = {p.stem for p in course_dir.glob("*.json")} - {"course", "cheatsheet", "facts"}
            for name in sorted({"course", "cheatsheet", "facts"} & set(lesson_ids)):
                report.add(f"{where}/course.json", f"a lesson cannot be called {name!r}: {name}.json is another file")
            lessons: dict[str, dict] = {}
            for extra in sorted(files - set(lesson_ids)):
                report.add(f"{where}/{extra}.json", "is not listed in course.json")
            for entry in course["lessons"]:
                path = course_dir / f"{entry['id']}.json"
                if not path.exists():
                    report.add(f"{where}/course.json", f"lesson {entry['id']!r} has no file {path.name}")
                    continue
                lesson = load_json(path, report)
                if lesson is None or schema_errors(lesson_validator, lesson, f"{where}/{path.name}", report):
                    continue
                if lesson["id"] != entry["id"]:
                    report.add(f"{where}/{path.name}", f"id {lesson['id']!r} differs from its file name")
                if lesson["title"] != entry["title"]:
                    report.add(f"{where}/{path.name}", "title differs from the one in course.json")
                check_lesson(lesson, f"{where}/{path.name}", set(lesson_ids), nodes, widget_validators, report, field in needs_facts)
                lessons[entry["id"]] = lesson
            sheet_path = course_dir / "cheatsheet.json"
            if sheet_path.exists():
                sheet = load_json(sheet_path, report)
                if sheet is not None and not schema_errors(cheatsheet_validator, sheet, f"{where}/cheatsheet.json", report):
                    check_cheatsheet(sheet, f"{where}/cheatsheet.json", set(lesson_ids), nodes, report)
            facts_path = course_dir / "facts.json"
            if facts_path.exists():
                facts = load_json(facts_path, report)
                # Only when every lesson could be read: otherwise its screens would be reported as missing.
                if facts is not None and not schema_errors(facts_validator, facts, f"{where}/facts.json", report) and len(lessons) == len(set(lesson_ids)):
                    check_facts(facts, f"{where}/facts.json", lessons, report)
            elif field in needs_facts:
                report.add(where, "has no facts.json: a course in this subject lists every fact with the page it came from")
            found[field].append((course_dir, course))
        check_tunnels([(str(d.relative_to(content.parent)) if content.parent in d.parents else str(d), c) for d, c in found[field]], report)
    return report, found


def resources_validator(schema_dir: Path):
    lesson = json.loads((schema_dir / "lesson.schema.json").read_text())
    resources = json.loads((schema_dir / "resources.schema.json").read_text())
    registry = Registry().with_resources([(s["$id"], Resource.from_contents(s)) for s in (lesson, resources)])
    return Draft202012Validator(resources, registry=registry)


def validate_resources(content: Path, public: Path, schema_dir: Path, report: Report, today: datetime.date | None = None) -> dict[str, list[tuple[Path, dict]]]:
    """Check content/<field>/resources/<node-id>.json; return, per field, the files that passed.

    Nothing here touches the network: `checked` is a claim that a person opened the URL,
    and the most this can do is make sure the claim is a real date that is not in the future.
    """
    today = today or datetime.date.today()
    validator = resources_validator(schema_dir)
    subjects = load_subjects(schema_dir)
    found: dict[str, list[tuple[Path, dict]]] = {}
    for resources_dir in sorted(content.glob("*/resources")):
        field = resources_dir.parent.name
        if field not in subjects:
            report.add(str(resources_dir), f"{field!r} is not a subject in schema/subjects.json")
            continue
        map_path = public / "content" / field / "map.json"
        if not map_path.exists():
            report.add(str(resources_dir), f"there is no map for {field!r} at {map_path}")
            continue
        nodes = map_ids(map_path)
        found[field] = []
        for path in sorted(p for p in resources_dir.iterdir() if p.is_file()):
            where = str(path.relative_to(content.parent)) if content.parent in path.parents else str(path)
            if path.suffix != ".json":
                report.add(where, "is not a .json file")
                continue
            document = load_json(path, report)
            if document is None or schema_errors(validator, document, where, report):
                continue
            if document["nodeId"] not in nodes:
                report.add(where, f"nodeId {document['nodeId']!r} is not a node of the {field} map")
            if path.stem != document["nodeId"]:
                report.add(where, f"the file must be named after nodeId ({document['nodeId']}.json)")
            seen: set[str] = set()
            for entry in document["resources"]:
                at = f"{where} resource {entry['id']!r}"
                if entry["id"] in seen:
                    report.add(at, "resource id repeats")
                seen.add(entry["id"])
                try:
                    checked = datetime.date.fromisoformat(entry["checked"])
                except ValueError:
                    report.add(at, f"checked {entry['checked']!r} is not a real date")
                    continue
                if checked > today:
                    report.add(at, f"checked {entry['checked']} is in the future")
            found[field].append((path, document))
    return found


def publish_resources(found: dict[str, list[tuple[Path, dict]]], public: Path, fields) -> list[Path]:
    """Replace public/content/<field>/resources/ with the checked files and an index of counts.

    Every field in `fields` gets an index, even with no resources, so a stale one never
    outlives its source and the app can read the index without a 404.
    """
    written = []
    for field in fields:
        if field in ("", ".", "..") or "/" in field or "\\" in field:
            raise ValueError(f"refusing to publish into {field!r}")
        target = public / "content" / field / "resources"
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        counts = {}
        for path, document in found.get(field, []):
            shutil.copyfile(path, target / f"{document['nodeId']}.json")
            written.append(target / f"{document['nodeId']}.json")
            counts[document["nodeId"]] = len(document["resources"])
        (target / "index.json").write_text(json.dumps({"format": 1, "nodes": counts}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        written.append(target / "index.json")
    return written


def review_steps(course_dir: Path, course: dict) -> list[dict[str, str]]:
    """The blocks a course's lessons mark `review: true`, in lesson order, as {lesson, step}.

    A marked choice or order block is listed under the same `step` key: the app joins on the id
    and shows whatever block it finds there.

    There is no rule here that a review step must not rest on a widget: nothing in a step says
    reliably whether its prompt can be answered without one. Whether a prompt stands on its own
    screen is for the author and the reviewer (course-authoring.md section 11).
    """
    marked = []
    for entry in course["lessons"]:
        lesson = json.loads((course_dir / f"{entry['id']}.json").read_text(encoding="utf-8"))
        marked += [{"lesson": entry["id"], "step": b["id"]} for b in lesson["blocks"] if b.get("type") in ("step", *QUIZ_TYPES) and b.get("review")]
    return marked


def publish(found: dict[str, list[tuple[Path, dict]]], public: Path) -> list[Path]:
    written = []
    for field, courses in found.items():
        target = public / "content" / field / "courses"
        # Replacing the whole folder is what drops courses that left the source. It may only
        # ever be this one folder, whatever `field` holds.
        if field in ("", ".", "..") or "/" in field or "\\" in field:
            raise ValueError(f"refusing to publish into {target}")
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        for course_dir, course in courses:
            out = target / course_dir.name
            out.mkdir()
            names = ["course"] + [entry["id"] for entry in course["lessons"]]
            names += [name for name in ("cheatsheet", "facts") if (course_dir / f"{name}.json").exists()]
            for name in names:
                shutil.copyfile(course_dir / f"{name}.json", out / f"{name}.json")
                written.append(out / f"{name}.json")
        # `cheatsheet: true` and `facts: true` are added here, in the published index only. They are not part of
        # course.schema.json: a course.json never says so, the folder does.
        # `review` (the steps lessons mark `review: true`, for spaced review) is added the same
        # way, and left out when empty.
        entries = []
        for d, course in courses:
            entry = {**course, **{name: True for name in ("cheatsheet", "facts") if (d / f"{name}.json").exists()}}
            marked = review_steps(d, course)
            if marked:
                entry["review"] = marked
            entries.append(entry)
        index = {"format": 1, "courses": entries}
        (target / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        written.append(target / "index.json")
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--publish", action="store_true", help="copy into public/ if everything passes")
    parser.add_argument("--content", type=Path, default=ROOT / "content")
    parser.add_argument("--editing", metavar="COURSE-ID", help="the course whose changed copy in local-content/ must pass; others that do not are left out")
    parser.add_argument("--public", type=Path, default=ROOT / "public")
    parser.add_argument("--schema", type=Path, default=ROOT / "schema")
    args = parser.parse_args(argv)

    report, found = validate(args.content, args.public, args.schema)
    broken = broken_copies(args.content, report, args.editing)
    if broken:
        for error in report.errors:
            print(f"  left out: {error}")
        print(f"Using the repo's own version of {', '.join(sorted(broken))}: the changed copy in local-content/ does not pass.")
        report, found = validate(args.content, args.public, args.schema, skip=broken)
    resources = validate_resources(args.content, args.public, args.schema, report)
    subjects = load_subjects(args.schema)
    check_maps(args.public, subjects, report)
    count = sum(len(c) for c in found.values())
    notes = sum(len(r) for r in resources.values())
    if report.errors:
        print(f"{len(report.errors)} problem(s); nothing published.", file=sys.stderr)
        for error in report.errors:
            print(f"  {error}", file=sys.stderr)
        return 1
    print(f"{count} course(s) valid." + (f" {notes} reading file(s) valid." if notes else ""))
    if args.publish:
        # Every subject gets its indexes, even with no courses yet, so the app reads an empty list and not a 404.
        found = {field: found.get(field, []) for field in subjects}
        written = publish(found, args.public) + publish_resources(resources, args.public, subjects)
        print(f"Published {len(written)} file(s) to {args.public / 'content'}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
