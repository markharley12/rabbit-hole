// The sums behind the lookup widget: a small table of hardware asked one
// request after another. It keeps either the blocks used last (a cache, a TLB)
// or a counter per entry that guesses a branch. tools/validate_courses.py
// counts the misses and wrong guesses the same way (both test the same
// examples, each with its count).

export interface Table {
  name: string
  /** Blocks: how many sets, and how many blocks one set holds. */
  sets?: number
  ways?: number
  /** Guesses: how many counters, of how many bits, all starting at `start`. */
  entries?: number
  bits?: number
  start?: number
  /** Guesses: how many of the last outcomes are mixed into the entry's number. */
  history?: number
  /** Misses or wrong guesses over the whole run. For the validator: never shown. */
  count?: number
}
export interface Setup {
  keeps: 'blocks' | 'guesses'
  /** Blocks: numbers ("0 1 0x2ABC"). Guesses: a branch and T (taken) or N ("AT AN BT"). */
  run: string
  tables: Table[]
  /** What one block is called, and how many bytes it has. */
  item?: string
  block?: number
  /** Each branch and the number its address stands for. */
  branches?: { name: string; at: number }[]
}
export interface Slot {
  /** The block held, or the counter; null when empty. */
  holds: number | null
  /** When it was last used, for choosing which to replace. */
  used: number
}
export interface State {
  slots: Slot[]
  /** The last outcomes, the newest as the lowest bit. */
  history: number
}
export interface Row {
  request: string
  /** A hit, or a right guess. */
  ok: boolean
  /** The slot it used. */
  slot: number
  say: string
  after: State
}

export const binary = (n: number, bits: number) => n.toString(2).padStart(bits, '0')
export const requests = (setup: Setup) => setup.run.split(' ')
const capital = (text: string) => text[0].toUpperCase() + text.slice(1)

export function begin(setup: Setup, table: Table): State {
  const empty = setup.keeps === 'blocks'
  const size = empty ? (table.sets ?? 1) * (table.ways ?? 1) : (table.entries ?? 1)
  return { slots: Array.from({ length: size }, () => ({ holds: empty ? null : (table.start ?? 0), used: -1 })), history: 0 }
}

function block(setup: Setup, table: Table, before: State, request: string, n: number): Row {
  const { item = 'block', block: size = 1 } = setup
  const { sets = 1, ways = 1 } = table
  const number = Math.floor(Number(request) / size)
  const set = number % sets
  const mine = before.slots.map((_, i) => i).filter((i) => Math.floor(i / ways) === set)
  const held = mine.find((i) => before.slots[i].holds === number)
  const slot = held ?? mine.reduce((a, b) => (before.slots[b].used < before.slots[a].used ? b : a))
  const old = before.slots[slot].holds
  const where = sets > 1 ? `set ${set}` : 'the table'
  const what = size > 1 ? `${request} is in ${item} ${number}` : `${capital(item)} ${number}`
  const say =
    held !== undefined
      ? `${what}${size > 1 ? ', which' : ''} is in ${where}: a hit.`
      : `${what}${size > 1 ? ', which' : ''} is not in ${where}: a miss. It ${old === null ? 'takes an empty place' : `replaces ${item} ${old}, ${ways > 1 ? 'the one used longest ago' : 'the only place it may go'}`}.`
  return { request, ok: held !== undefined, slot, say, after: { ...before, slots: before.slots.map((s, i) => (i === slot ? { holds: number, used: n } : s)) } }
}

function guess(setup: Setup, table: Table, before: State, request: string, n: number): Row {
  const { entries = 1, bits = 2, history = 0 } = table
  const name = request.slice(0, -1)
  const taken = request.endsWith('T')
  const at = setup.branches?.find((b) => b.name === name)?.at ?? 0
  const slot = (at ^ before.history) % entries
  const counter = before.slots[slot].holds!
  const says = counter >= 2 ** (bits - 1)
  const next = Math.max(0, Math.min(2 ** bits - 1, counter + (taken ? 1 : -1)))
  const word = (yes: boolean) => (yes ? 'taken' : 'not taken')
  const ok = says === taken
  const say = `Branch ${name}${history ? `, after ${binary(before.history, history)},` : ''} uses entry ${slot}. It holds ${binary(counter, bits)}, so the guess is ${word(says)}. The branch is ${word(taken)}: ${ok ? 'right' : 'wrong'}. The entry ${next === counter ? 'stays at' : 'goes to'} ${binary(next, bits)}.`
  return { request, ok, slot, say, after: { slots: before.slots.map((s, i) => (i === slot ? { holds: next, used: n } : s)), history: ((before.history << 1) | Number(taken)) % 2 ** history } }
}

/** What each request finds and leaves behind. */
export function play(setup: Setup, table: Table): Row[] {
  let now = begin(setup, table)
  return requests(setup).map((request, n) => {
    const row = (setup.keeps === 'blocks' ? block : guess)(setup, table, now, request, n)
    now = row.after
    return row
  })
}
