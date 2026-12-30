// What sounding notes add up to, with no React and no sound in it.

/** How long a sound is left on with nobody touching it, in ms. */
export const QUIET_AFTER = 15_000
/** One note of a tune played in turn, in seconds. */
export const TURN = 0.7

/** One note at time t (seconds): `overtones` sines at 1, 2, 3… times its frequency, the nth 1/n as strong. */
const raw = (hz: number, overtones: number, t: number) => {
  let sum = 0
  for (let n = 1; n <= overtones; n++) sum += Math.sin(2 * Math.PI * n * hz * t) / n
  return sum
}

/** The highest a note with these overtones reaches, so every note can be drawn (and played) to a peak of 1. */
export function peak(overtones: number): number {
  let top = 0
  for (let i = 0; i <= 1000; i++) top = Math.max(top, raw(1, overtones, i / 2000))
  return top
}

/** The sum of the notes over the first `ms` milliseconds, as [0 to 1 across, −1 to 1 high]. */
export function wave(hzs: readonly number[], overtones: number, ms: number): [number, number][] {
  if (!hzs.length) return []
  const cycles = (Math.max(...hzs) * overtones * ms) / 1000
  const n = Math.round(Math.min(6000, Math.max(300, cycles * 10)))
  const high = peak(overtones) * Math.max(2, hzs.length) // one note alone is drawn half as high as two together can be
  return Array.from({ length: n + 1 }, (_, i) => [i / n, hzs.reduce((sum, hz) => sum + raw(hz, overtones, (i / n) * (ms / 1000)), 0) / high])
}

/** The small whole numbers a ratio is, as "3 : 2", or null. An equal-tempered fifth (1.4983) is not 3 : 2. */
export function wholeRatio(ratio: number): string | null {
  for (let b = 1; b <= 16; b++) {
    const a = Math.round(ratio * b)
    if (Math.abs(ratio - a / b) < 0.0003) return `${a} : ${b}`
  }
  return null
}
