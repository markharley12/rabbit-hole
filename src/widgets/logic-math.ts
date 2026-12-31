// A circuit of logic gates: what every wire carries, and where the wires run. No React in it.
// tools/validate_courses.py (check_logic) does the same sums, so a change here is a change there.

export type Kind = 'not' | 'and' | 'or' | 'nand' | 'nor' | 'xor' | 'adder'
export interface Input {
  id: string
  name: string
  col: number
  row: number
  on?: boolean
}
export interface Gate {
  id: string
  kind: Kind
  col: number
  row: number
  /** What feeds it: ids of inputs or gates, or `x.carry` for an adder's second output. */
  in: string[]
}
export interface Lamp {
  name: string
  col: number
  row: number
  from: string
}
export type Values = Record<string, boolean>

const RULE: Record<Kind, (v: boolean[]) => boolean> = {
  not: ([a]) => !a,
  and: (v) => v.every(Boolean),
  or: (v) => v.some(Boolean),
  nand: (v) => !v.every(Boolean),
  nor: (v) => !v.some(Boolean),
  xor: (v) => v.filter(Boolean).length % 2 === 1,
  adder: (v) => v.filter(Boolean).length % 2 === 1,
}

/** Every value once the circuit has settled, starting from what it held before (so a latch remembers). Null if it never settles. */
export function settle(gates: readonly Gate[], inputs: Values, before: Values = {}): Values | null {
  const now: Values = { ...before, ...inputs }
  for (let pass = 0; pass <= 2 * gates.length + 2; pass++) {
    let changed = false
    const put = (id: string, value: boolean) => {
      if (now[id] !== value) changed = true
      now[id] = value
    }
    for (const g of gates) {
      const v = g.in.map((id) => now[id] ?? false)
      put(g.id, RULE[g.kind](v))
      if (g.kind === 'adder') put(`${g.id}.carry`, v.filter(Boolean).length >= 2)
    }
    if (!changed) return now
  }
  return null
}

/** One gate delay on: every gate at once answers to what its inputs were. The same object back once nothing changes. */
export function tick(gates: readonly Gate[], now: Values): Values {
  const next: Values = { ...now }
  for (const g of gates) {
    const v = g.in.map((id) => now[id] ?? false)
    next[g.id] = RULE[g.kind](v)
    if (g.kind === 'adder') next[`${g.id}.carry`] = v.filter(Boolean).length >= 2
  }
  return Object.keys(next).every((id) => next[id] === now[id]) ? now : next
}

/** The number some wires spell, the largest place first; `signed` counts the first as negative (two's complement). */
export const number = (bits: readonly boolean[], signed = false) =>
  bits.reduce((sum, bit, i) => sum + (bit ? 2 ** (bits.length - 1 - i) * (signed && i === 0 ? -1 : 1) : 0), 0)

export const ROW = 40
export const BOX = [44, 28] as const
const EDGE = 26
export const height = (rows: number) => rows * ROW + 8
export const place = (col: number, row: number, cols: number): [number, number] => [EDGE + ((col - 1) * (320 - 2 * EDGE)) / (cols - 1), (row - 0.5) * ROW + 4]
/** How far from its middle each of a gate's ways in sits. */
export const pins = (n: number) => (n === 1 ? [0] : n === 2 ? [-8, 8] : [-10, 0, 10])

export interface Wire {
  from: string
  points: [number, number][]
}

/** Right-angled wires, each source with its own lane between the columns, so that two never lie on each other. */
export function wires(inputs: readonly Input[], gates: readonly Gate[], lamps: readonly Lamp[], cols: number): Wire[] {
  const gap = 320 - 2 * EDGE
  const half = BOX[0] / 2
  const source = new Map<string, { col: number; row: number; x: number; y: number }>()
  for (const s of [...inputs, ...gates]) {
    const [x, y] = place(s.col, s.row, cols)
    const adder = 'kind' in s && s.kind === 'adder'
    source.set(s.id, { ...s, x: x + ('kind' in s ? half : 16), y: adder ? y - 7 : y })
    if (adder) source.set(`${s.id}.carry`, { ...s, x: x + half, y: y + 7 })
  }
  const room = gap / (cols - 1) - BOX[0]
  const ids = [...source.keys()]
  /** The lane of a source in the gap to the right of a column. */
  const lane = (id: string, col: number) => {
    const near = ids.filter((i) => Math.abs(source.get(i)!.col - source.get(id)!.col) < 0.01)
    const spread = near.length < 2 ? 0 : near.indexOf(id) / (near.length - 1) - 0.5
    return place(col, 1, cols)[0] + half + room / 2 + spread * room * 0.6
  }
  const boxes = [...inputs, ...gates].map((b) => ({ col: b.col, y: place(1, b.row, cols)[1] }))
  const clear = (y: number, a: number, b: number) => !boxes.some((o) => o.col > a && o.col < b && Math.abs(o.y - y) < BOX[1] / 2 + 3)
  const run = (from: string, col: number, row: number, pin: number, wide: number): Wire => {
    const s = source.get(from)!
    const [tx, ty] = place(col, row, cols)
    const end: [number, number] = [tx - wide, ty + pin]
    const start: [number, number] = [s.x, s.y]
    if (col > s.col) {
      // Turn just before the target when the way there is clear at the source's height, else straight after the source.
      const x = clear(s.y, s.col, col) ? lane(from, col - 1) : lane(from, s.col)
      return { from, points: [start, [x, s.y], [x, end[1]], end] }
    }
    // Back to its own column or an earlier one: through the space between two rows.
    const up = row <= s.row
    const y = place(1, s.row, cols)[1] + (up ? -ROW / 2 : ROW / 2) + (up ? 3 : -3)
    const [right, left] = [lane(from, s.col), end[0] - (up ? 7 : 12)]
    return { from, points: [start, [right, s.y], [right, y], [left, y], [left, end[1]], end] }
  }
  return [...gates.flatMap((g) => g.in.map((from, i) => run(from, g.col, g.row, pins(g.in.length)[i], half))), ...lamps.map((l) => run(l.from, l.col, l.row, 0, 13))]
}
