// The geometry of a drawing, with no React in it: a picture 320 units wide
// made of plain shapes and labels. tools/validate_courses.py mirrors the
// numbers and formulas below to refuse a drawing whose words would not be
// readable or whose labels point at nothing, since the session that writes
// one cannot see it.

export type Point = [number, number]
export type Tone = 'blue' | 'red' | 'green' | 'purple' | 'amber' | 'teal' | 'pink' | 'brown' | 'grey' | 'plain' | 'none'

interface Common {
  repeat?: { cols?: number; rows?: number; dx?: number; dy?: number }
  part?: string
  in?: number[]
}
interface Filled extends Common {
  tone: Tone
  strong?: boolean
  dash?: boolean
}
export type Shape =
  | (Filled & { kind: 'rect'; x: number; y: number; w: number; h: number; round?: number })
  | (Filled & { kind: 'block'; x: number; y: number; w: number; h: number; d: number; z?: number })
  | (Filled & { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number })
  | (Filled & { kind: 'polygon'; points: Point[]; curve?: boolean })
  | (Common & { kind: 'line'; points: Point[]; curve?: boolean; arrow?: 'end' | 'both'; thick?: boolean; tone?: Tone; dash?: boolean })

export interface Label {
  text: string
  at: Point
  align?: 'start' | 'middle' | 'end'
  to?: Point
  part?: string
  in?: number[]
}

export const WIDTH = 320
/** Room for one character of a label, and for one line of it. */
export const CHAR = 6.6
export const LINE = 14
/** Between a label and the start of the line from it. */
export const LEADER_GAP = 4
/** How far a point one unit back is drawn to the right and up. */
export const SLANT = 0.5

/** Whether a shape or label is in the frame (counted from 1); all are when there are no frames. */
export const isIn = (thing: { in?: number[] }, frame: number) => !thing.in || thing.in.includes(frame)

/** Where each copy of a repeated shape stands, from the first. */
export function copies({ repeat }: Common): Point[] {
  const { cols = 1, rows = 1, dx = 0, dy = 0 } = repeat ?? {}
  return Array.from({ length: cols * rows }, (_, i): Point => [(i % cols) * dx, Math.floor(i / cols) * dy])
}

/** The three faces of a block that can be seen. */
export function blockFaces(b: { x: number; y: number; w: number; h: number; d: number; z?: number }): Record<'front' | 'top' | 'side', Point[]> {
  const z = (b.z ?? 0) * SLANT
  const d = b.d * SLANT
  const [x, y] = [b.x + z, b.y - z]
  return {
    front: [[x, y], [x + b.w, y], [x + b.w, y + b.h], [x, y + b.h]],
    top: [[x, y], [x + d, y - d], [x + b.w + d, y - d], [x + b.w, y]],
    side: [[x + b.w, y], [x + b.w + d, y - d], [x + b.w + d, y + b.h - d], [x + b.w, y + b.h]],
  }
}

/** An SVG path through the points: straight, or smooth (Catmull-Rom), and closed or not. */
export function pathThrough(points: Point[], curve = false, closed = false): string {
  const n = points.length
  const start = `M${points[0].join(' ')}`
  if (!curve) return start + points.slice(1).map((p) => `L${p.join(' ')}`).join('') + (closed ? 'Z' : '')
  const at = (i: number) => (closed ? points[(i + n) % n] : points[Math.min(Math.max(i, 0), n - 1)])
  const parts = Array.from({ length: closed ? n : n - 1 }, (_, i) => {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const near = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6]
    const far = [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6]
    return `C${near.join(' ')} ${far.join(' ')} ${c.join(' ')}`
  })
  return start + parts.join('') + (closed ? 'Z' : '')
}

export interface Placed {
  lines: string[]
  x: number
  y: number
  w: number
  h: number
  /** From the label's edge to what it names. */
  leader?: [Point, Point]
}

/** The room a label takes, and the line from it to what it names. */
export function placeLabel(label: Label): Placed {
  const lines = label.text.split('\n')
  const w = Math.max(...lines.map((line) => line.length)) * CHAR
  const h = lines.length * LINE
  const x = label.at[0] - (label.align === 'start' ? 0 : label.align === 'end' ? w : w / 2)
  const y = label.at[1] - h / 2
  const { to } = label
  if (!to) return { lines, x, y, w, h }
  const from: Point = [Math.min(Math.max(to[0], x), x + w), Math.min(Math.max(to[1], y), y + h)]
  // It starts a little off the words: bold letters run slightly wider than CHAR.
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  const off = Math.min(LEADER_GAP, length / 2) / (length || 1)
  return { lines, x, y, w, h, leader: [[from[0] + (to[0] - from[0]) * off, from[1] + (to[1] - from[1]) * off], to] }
}
