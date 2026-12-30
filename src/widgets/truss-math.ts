// The forces in a pin-jointed truss, with no React in it. tools/validate_courses.py checks with the same sums
// that a truss stands up and can be worked out.

export interface Joint {
  id: string
  at: [number, number]
}

/** Solve A x = b, or null when there is no one answer. */
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length
  const m = a.map((row, i) => [...row, b[i]])
  for (let c = 0; c < n; c++) {
    let best = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[best][c])) best = r
    if (Math.abs(m[best][c]) < 1e-9) return null
    ;[m[c], m[best]] = [m[best], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]
    }
  }
  return m.map((row, i) => row[n] / row[i])
}

export interface Forces {
  /** In the bars' order: pulled is positive, pushed negative. */
  bars: number[]
  /** Upward push of the pin and of the roller. */
  pin: number
  roller: number
}

/** A load straight down on one joint; the pin holds both ways, the roller only up. Down is +y, as on screen. */
export function forces(joints: readonly Joint[], bars: readonly [string, string][], pin: string, roller: string, loaded: string, load: number): Forces | null {
  if (bars.length + 3 !== 2 * joints.length) return null
  const index = new Map(joints.map((j, i) => [j.id, i]))
  const size = 2 * joints.length
  const a = Array.from({ length: size }, () => new Array<number>(size).fill(0))
  const b = new Array<number>(size).fill(0)
  bars.forEach(([from, to], k) => {
    const [i, j] = [index.get(from)!, index.get(to)!]
    const [dx, dy] = [joints[j].at[0] - joints[i].at[0], joints[j].at[1] - joints[i].at[1]]
    const long = Math.hypot(dx, dy)
    a[2 * i][k] = dx / long
    a[2 * i + 1][k] = dy / long
    a[2 * j][k] = -dx / long
    a[2 * j + 1][k] = -dy / long
  })
  const [p, r] = [index.get(pin)!, index.get(roller)!]
  a[2 * p][bars.length] = 1
  a[2 * p + 1][bars.length + 1] = -1
  a[2 * r + 1][bars.length + 2] = -1
  b[2 * index.get(loaded)! + 1] = -load
  const x = solve(a, b)
  return x && { bars: x.slice(0, bars.length).map((f) => (Math.abs(f) < load * 1e-6 ? 0 : f)), pin: x[bars.length + 1], roller: x[bars.length + 2] }
}
