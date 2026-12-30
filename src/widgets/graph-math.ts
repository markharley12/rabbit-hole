// The sums behind the graph widget: a small formula language for curves and
// read-outs, and round numbers for the axes. No eval() anywhere.
// tools/validate_courses.py reads the same language (a test compares the two),
// so that a formula that would break or leave the picture is refused before
// it is published.
//
//   numbers 2, 0.5, pi      variables: x and the sliders' letters
//   + - * / ^ ( )           (every * is written: 2*x, not 2x)
//   sin cos exp ln sqrt abs min(a, b) max(a, b)

export type Env = Record<string, number>
export type Formula = (env: Env) => number

const FUNCTIONS: Record<string, [number, (...args: number[]) => number]> = {
  sin: [1, Math.sin],
  cos: [1, Math.cos],
  exp: [1, Math.exp],
  ln: [1, Math.log],
  sqrt: [1, Math.sqrt],
  abs: [1, Math.abs],
  min: [2, Math.min],
  max: [2, Math.max],
}

/** A formula ready to be worked out; throws on one that cannot be read. */
export function compile(text: string, vars: readonly string[]): Formula {
  const tokens = text.match(/\d+\.?\d*|\.\d+|[A-Za-z]+|[-+*/^(),]|\S/g) ?? []
  let at = 0
  const eat = (token: string) => {
    if (tokens[at] !== token) throw new Error(`expected "${token}" in "${text}"`)
    at++
  }
  const sum = (): Formula => {
    let left = product()
    while (tokens[at] === '+' || tokens[at] === '-') {
      const [a, sign] = [left, tokens[at++] === '+' ? 1 : -1]
      const b = product()
      left = (env) => a(env) + sign * b(env)
    }
    return left
  }
  const product = (): Formula => {
    let left = signed()
    while (tokens[at] === '*' || tokens[at] === '/') {
      const [a, times] = [left, tokens[at++] === '*']
      const b = signed()
      left = times ? (env) => a(env) * b(env) : (env) => a(env) / b(env)
    }
    return left
  }
  const signed = (): Formula => {
    if (tokens[at] !== '-') return power()
    at++
    const a = signed()
    return (env) => -a(env)
  }
  const power = (): Formula => {
    const a = atom()
    if (tokens[at] !== '^') return a
    at++
    const b = signed()
    return (env) => a(env) ** b(env)
  }
  const atom = (): Formula => {
    const token = tokens[at++] ?? ''
    if (/^[\d.]/.test(token)) return () => Number(token)
    if (token === '(') {
      const inside = sum()
      eat(')')
      return inside
    }
    if (token === 'pi') return () => Math.PI
    if (Object.hasOwn(FUNCTIONS, token)) {
      const [count, f] = FUNCTIONS[token]
      eat('(')
      const args = [sum()]
      while (args.length < count) {
        eat(',')
        args.push(sum())
      }
      eat(')')
      return (env) => f(...args.map((a) => a(env)))
    }
    if (vars.includes(token)) return (env) => env[token]
    throw new Error(`"${token}" means nothing in "${text}"`)
  }
  const whole = sum()
  if (at < tokens.length) throw new Error(`"${tokens[at]}" is not expected in "${text}"`)
  return whole
}

/** Round numbers from min to max for an axis: steps of 1, 2 or 5 times a power of ten, about `about` of them. */
export function ticks(min: number, max: number, about: number): number[] {
  const rough = (max - min) / about
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((k) => k * power).find((s) => s >= rough * 0.999)!
  const first = Math.ceil(min / step - 1e-9)
  return Array.from({ length: Math.floor(max / step + 1e-9) - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
}

/** 12,500 or 0.25: as many places as asked for, or as few as it needs. */
export function show(value: number, places?: number): string {
  if (!Number.isFinite(value)) return '–'
  const text = value.toLocaleString('en-GB', places === undefined ? { maximumSignificantDigits: 4 } : { minimumFractionDigits: places, maximumFractionDigits: places })
  return text.replace(/^-(?=[0.,]*$)/, '').replace('-', '−')
}

/** A curve given by points, at x: straight between them, nothing outside. */
export function between(points: [number, number][], x: number): number {
  const i = points.findIndex((p) => p[0] >= x)
  if (i < 0 || (i === 0 && points[0][0] > x)) return NaN
  if (points[i][0] === x) return points[i][1]
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]]
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}

/** A curve's value at the slider's number, which may run downwards; past either end by a rounding error it is the end's. */
export function valueAt(points: [number, number][], now: number): number {
  const rising = points[0][0] < points[points.length - 1][0] ? points : points.slice().reverse()
  return between(rising, Math.min(Math.max(now, rising[0][0]), rising[rising.length - 1][0]))
}

/** Runs of points inside [low, high], cut where a curve leaves the picture, so nothing is drawn outside it. */
export function visible(points: [number, number][], low: number, high: number): [number, number][][] {
  const runs: [number, number][][] = []
  let run: [number, number][] = []
  const inside = (y: number) => y >= low && y <= high
  const close = () => {
    if (run.length > 1) runs.push(run)
    run = []
  }
  points.forEach((p, i) => {
    const before = points[i - 1]
    if (before && Number.isFinite(before[1]) && Number.isFinite(p[1]) && inside(before[1]) !== inside(p[1])) {
      const out = inside(p[1]) ? before[1] : p[1]
      const edge = out > high ? high : low
      const cut: [number, number] = [before[0] + ((p[0] - before[0]) * (edge - before[1])) / (p[1] - before[1]), edge]
      run.push(cut)
      if (!inside(p[1])) return close()
    }
    if (inside(p[1])) run.push(p)
    else close()
  })
  close()
  return runs
}
