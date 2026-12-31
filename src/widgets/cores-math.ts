// The sums behind the cores widget: cores that run short programs over one
// memory, one instruction at a time, with caches that follow the MESI rules
// and, if asked for, a store buffer each. tools/validate_courses.py runs the
// same machine (a test compares the two) to find every way it can end.
import { compile } from './graph-math.ts'

export type Op =
  | { load: string; to: string }
  | { store: string; from: string }
  | { set: string; to: string }
  | { swap: string; with: string; to: string }
  | { add: string; by: string; to: string }
  | { goto: number; if?: string }
  | { fence: true }
export interface Core {
  name: string
  code: Op[]
}
export interface Cell {
  name: string
  value: number
  /** Cells with the same line share a cache line; without one a cell has its own. */
  line?: string
}
export type Held = 'M' | 'E' | 'S'
export interface Machine {
  at: number[]
  registers: Record<string, number>[]
  /** What the last write to reach the caches left. */
  value: Record<string, number>
  /** What the memory chips hold: behind `value` while some cache holds a line modified. */
  memory: Record<string, number>
  caches: Record<string, Held>[]
  buffers: [string, number][][]
  trips: number
}
export interface Setup {
  memory: Cell[]
  cores: Core[]
  caches?: boolean
  buffers?: boolean
}

export const lineOf = (setup: Setup, name: string) => setup.memory.find((c) => c.name === name)?.line ?? name

export function begin({ memory, cores }: Setup): Machine {
  const values = Object.fromEntries(memory.map((c) => [c.name, c.value]))
  return { at: cores.map(() => 0), registers: cores.map(() => ({})), value: values, memory: values, caches: cores.map(() => ({})), buffers: cores.map(() => []), trips: 0 }
}

/** A line of a program as he reads it. */
export function write(op: Op): string {
  if ('load' in op) return `${op.to} = ${op.load}`
  if ('store' in op) return `${op.store} = ${op.from}`
  if ('set' in op) return `${op.set} = ${op.to}`
  if ('swap' in op) return `${op.to} = swap(${op.swap}, ${op.with})`
  if ('add' in op) return `${op.to} = add(${op.add}, ${op.by})`
  if ('goto' in op) return op.if === undefined ? `go to ${op.goto}` : `if ${op.if}: go to ${op.goto}`
  return 'fence'
}

const work = (text: string, registers: Record<string, number>) => compile(text, Object.keys(registers))(registers)

/** Gets a line into a core's cache, to read or to write, by the MESI rules; what it took, in words. */
function fetch(setup: Setup, m: Machine, core: number, name: string, writing: boolean): string {
  if (!setup.caches) return ''
  const line = lineOf(setup, name)
  const mine = m.caches[core][line]
  if (mine && (!writing || mine !== 'S')) {
    if (writing) m.caches[core] = { ...m.caches[core], [line]: 'M' }
    return mine === 'E' && writing ? 'A hit: no other cache has the line, so no one need be told.' : 'A hit: its own cache has the line.'
  }
  m.trips++
  const others = m.caches.flatMap((c, i) => (i !== core && c[line] ? [i] : []))
  const names = others.map((i) => setup.cores[i].name).join(' and ')
  const dirty = others.some((i) => m.caches[i][line] === 'M')
  if (dirty) m.memory = { ...m.memory, ...Object.fromEntries(setup.memory.filter((c) => lineOf(setup, c.name) === line).map((c) => [c.name, m.value[c.name]])) }
  m.caches = m.caches.map((c, i) => {
    if (i === core) return { ...c, [line]: writing ? 'M' : others.length ? 'S' : 'E' }
    if (!c[line]) return c
    return writing ? Object.fromEntries(Object.entries(c).filter(([held]) => held !== line)) : { ...c, [line]: 'S' }
  })
  const got = dirty ? `${names} had it modified and hands it over` : others.length ? `${names} had a copy too` : 'it comes from memory'
  if (mine) return `It had only a shared copy: ${names ? `${names} must drop theirs first` : 'it must ask first'}.`
  return `A miss: ${got}${writing && others.length ? ', and drops its copy' : ''}.`
}

function commit(setup: Setup, m: Machine, core: number, name: string, value: number): string {
  const said = fetch(setup, m, core, name, true)
  m.value = { ...m.value, [name]: value }
  if (!setup.caches) m.memory = m.value
  return said
}

/** The oldest store that waits in a core's buffer goes out; null when none waits. */
export function send(setup: Setup, before: Machine, core: number): [Machine, string] | null {
  const [first, ...rest] = before.buffers[core]
  if (!first) return null
  const m = { ...before, caches: [...before.caches], buffers: before.buffers.map((b, i) => (i === core ? rest : b)) }
  const said = commit(setup, m, core, ...first)
  return [m, `${setup.cores[core].name}'s store ${first[0]} = ${first[1]} leaves its buffer: now every core can see it. ${said}`.trim()]
}

/** One instruction of one core; null when its program is over. */
export function step(setup: Setup, before: Machine, core: number): [Machine, string] | null {
  const op = setup.cores[core].code[before.at[core]]
  if (!op) return null
  const who = setup.cores[core].name
  let m: Machine = { ...before, at: before.at.map((n, i) => (i === core ? n + 1 : n)), caches: [...before.caches] }
  const registers = before.registers[core]
  const keep = (name: string, value: number) => (m.registers = m.registers.map((r, i) => (i === core ? { ...r, [name]: value } : r)))
  const head = `${who} runs ${write(op)}.`
  const drain = () => {
    for (let next = send(setup, m, core); next; next = send(setup, m, core)) m = next[0]
  }
  if ('load' in op) {
    const waiting = m.buffers[core].filter(([name]) => name === op.load).at(-1)
    if (waiting) {
      keep(op.to, waiting[1])
      return [m, `${head} It gets ${waiting[1]} from its own store buffer.`]
    }
    const said = fetch(setup, m, core, op.load, false)
    keep(op.to, m.value[op.load])
    return [m, `${head} It gets ${m.value[op.load]}. ${said}`.trim()]
  }
  if ('store' in op) {
    const value = work(op.from, registers)
    if (setup.buffers) {
      m.buffers = m.buffers.map((b, i) => (i === core ? [...b, [op.store, value]] : b))
      return [m, `${head} The ${value} waits in its store buffer: no other core can see it yet.`]
    }
    return [m, `${head} It writes ${value}. ${commit(setup, m, core, op.store, value)}`.trim()]
  }
  if ('set' in op) {
    keep(op.set, work(op.to, registers))
    return [m, `${head} That is ${m.registers[core][op.set]}, in a register: no other core can see it.`]
  }
  if ('goto' in op) {
    const goes = op.if === undefined || work(op.if, registers) !== 0
    if (goes) m.at = m.at.map((n, i) => (i === core ? op.goto - 1 : n))
    return [m, op.if === undefined ? head : `${head} ${op.if} is ${work(op.if, registers)}, so it ${goes ? `goes to ${op.goto}` : 'carries on'}.`]
  }
  drain()
  if ('fence' in op) return [m, `${head} Its store buffer is empty now.`]
  const name = 'swap' in op ? op.swap : op.add
  const old = m.value[name]
  const value = 'swap' in op ? work(op.with, registers) : old + work(op.by, registers)
  const said = commit(setup, m, core, name, value)
  keep(op.to, old)
  return [m, `${head} In one go it reads ${old} and writes ${value}. ${said}`.trim()]
}

export const over = (setup: Setup, m: Machine) => setup.cores.every((c, i) => m.at[i] >= c.code.length && !m.buffers[i].length)

/** The watched registers and cells once every program is over, as "a = 1, x = 2". */
export function ending(m: Machine, watch: string[]): string {
  return watch.map((name) => `${name} = ${name in m.value ? m.value[name] : (m.registers.find((r) => name in r)?.[name] ?? '–')}`).join(', ')
}
