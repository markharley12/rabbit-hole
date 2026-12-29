// Shares and draws, with no React in it.

export interface Outcome {
  name: string
  /** Its share of the draws, before scaling to a total of 1. With a temperature: its score. */
  weight: number
  tone?: string
}

/** Each outcome's chance. With a temperature the weights are scores, and go through softmax. */
export function chances(outcomes: readonly Outcome[], temperature?: number): number[] {
  const top = Math.max(...outcomes.map((o) => o.weight))
  const raw = outcomes.map((o) => (temperature === undefined ? o.weight : Math.exp((o.weight - top) / temperature)))
  const total = raw.reduce((a, b) => a + b, 0)
  return raw.map((r) => r / total)
}

/** The outcome a random number from 0 up to 1 lands on, the shares laid end to end. */
export function pickAt(shares: readonly number[], random: number): number {
  let left = random
  for (let i = 0; i < shares.length; i++) {
    left -= shares[i]
    if (left < 0) return i
  }
  return shares.reduce((last, s, i) => (s > 0 ? i : last), 0) // a rounding error past the end
}
