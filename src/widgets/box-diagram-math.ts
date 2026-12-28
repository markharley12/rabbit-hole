// Where the boxes and arrows of a box-diagram go, with no React in it. Boxes
// sit on a grid of up to three columns; an arrow is one straight line between
// two boxes. tools/validate_courses.py mirrors the numbers below to refuse an
// arrow that would run through a third box or a name that would not fit.

import { wrapLabel } from '../map/layout.ts'

export interface Part {
  id: string
  name: string
  col: number
  row: number
  say: string
}
export interface Arrow {
  from: string
  to: string
}
export interface DiagramStep {
  part: string
  say: string
}

export const WIDTH = 320
export const BOX_W = 88
export const BOX_H = 56
export const GAP_X = 24
export const GAP_Y = 30
export const MARGIN = 4
/** The longest word a box holds at its text size. */
export const WORD = 12
const LINES = 3
/** How far each of a pair of opposite arrows moves aside, so both show. */
const ASIDE = 8

export interface Box {
  part: Part
  x: number
  y: number
  lines: string[]
}
export interface Line {
  arrow: Arrow
  x1: number
  y1: number
  x2: number
  y2: number
}
export interface Diagram {
  height: number
  boxes: Box[]
  lines: Line[]
}

type Point = [number, number]

/** Where the ray from inside a box towards `to` leaves the box. */
function leave(box: Box, from: Point, to: Point): Point {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const tx = dx === 0 ? Infinity : ((dx > 0 ? box.x + BOX_W : box.x) - from[0]) / dx
  const ty = dy === 0 ? Infinity : ((dy > 0 ? box.y + BOX_H : box.y) - from[1]) / dy
  const t = Math.min(tx, ty)
  return [from[0] + dx * t, from[1] + dy * t]
}

export function layoutDiagram(parts: Part[], arrows: Arrow[]): Diagram {
  const cols = Math.max(...parts.map((p) => p.col))
  const rows = Math.max(...parts.map((p) => p.row))
  const left = (WIDTH - cols * BOX_W - (cols - 1) * GAP_X) / 2
  const boxes = parts.map((part) => ({
    part,
    x: left + (part.col - 1) * (BOX_W + GAP_X),
    y: MARGIN + (part.row - 1) * (BOX_H + GAP_Y),
    lines: wrapLabel(part.name, WORD, LINES),
  }))
  const byId = new Map(boxes.map((box) => [box.part.id, box]))
  const joined = new Set(arrows.map((a) => `${a.from} ${a.to}`))
  const lines = arrows.flatMap((arrow): Line[] => {
    const [a, b] = [byId.get(arrow.from), byId.get(arrow.to)]
    if (!a || !b || a === b) return []
    let from: Point = [a.x + BOX_W / 2, a.y + BOX_H / 2]
    let to: Point = [b.x + BOX_W / 2, b.y + BOX_H / 2]
    if (joined.has(`${arrow.to} ${arrow.from}`)) {
      // Each keeps to its own left, so the two never share a line.
      const length = Math.hypot(to[0] - from[0], to[1] - from[1])
      const [ox, oy] = [((to[1] - from[1]) / length) * ASIDE, (-(to[0] - from[0]) / length) * ASIDE]
      from = [from[0] + ox, from[1] + oy]
      to = [to[0] + ox, to[1] + oy]
    }
    const [start, end] = [leave(a, from, to), leave(b, to, from)]
    return [{ arrow, x1: start[0], y1: start[1], x2: end[0], y2: end[1] }]
  })
  return { height: 2 * MARGIN + rows * BOX_H + (rows - 1) * GAP_Y, boxes, lines }
}

/** The arrow a step arrives by: from the part before it, when that is another part. */
export function arrivesBy(steps: DiagramStep[], at: number): Arrow | undefined {
  const [before, here] = [steps[at - 1]?.part, steps[at]?.part]
  return before && here && before !== here ? { from: before, to: here } : undefined
}
