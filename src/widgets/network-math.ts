// A network of places and links, with no React in it: the shortest way between two places, and the
// size of a place's box. tools/validate_courses.py mirrors `boxWidth` and the numbers.

export interface Place {
  id: string
  name: string
  at: [number, number]
  tone?: string
}
export interface Link {
  from: string
  to: string
  /** What going along it takes. Default 1. */
  cost?: number
}

export const BOX_H = 30
export const boxWidth = (name: string) => Math.max(34, name.length * 6.6 + 12)

/** What a link is called when it is cut; the two ends say which. */
export const linkId = (link: Link) => `${link.from}-${link.to}`

/** Where a link's cost is written: the middle of what shows between the two boxes, or beside the line when too little shows. */
export function costAt(a: Place, b: Place, text: string): [number, number] {
  const [dx, dy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]]
  const long = Math.hypot(dx, dy) || 1
  // How far along the line the box of `p` reaches, as a share of the whole.
  const covered = (p: Place) => Math.min(boxWidth(p.name) / 2 / (Math.abs(dx) || 1e-9), BOX_H / 2 / (Math.abs(dy) || 1e-9), 0.5)
  const [start, end] = [covered(a), 1 - covered(b)]
  const t = (start + end) / 2
  const across = Math.abs(dx) >= Math.abs(dy)
  const room = (end - start) * long - (across ? text.length * 7 : 12)
  const beside = room >= 16 ? 0 : across ? 13 : 8 + text.length * 3.5
  // Above a line that runs across, to the right of one that runs down.
  const side = across ? (dx > 0 ? 1 : -1) : dy > 0 ? 1 : -1
  return [a.at[0] + dx * t + (side * beside * dy) / long, a.at[1] + dy * t - (side * beside * dx) / long]
}

export interface Way {
  places: string[]
  links: Set<string>
  cost: number
}

/** The way with the least cost, along links not cut, or null. The first found wins a tie, so it never flickers. */
export function shortest(places: readonly Place[], links: readonly Link[], from: string, to: string, cut: ReadonlySet<string> = new Set()): Way | null {
  const best = new Map<string, Way>([[from, { places: [from], links: new Set(), cost: 0 }]])
  const left = new Set(places.map((p) => p.id))
  while (left.size) {
    let here: string | undefined
    for (const id of left) if (best.has(id) && (here === undefined || best.get(id)!.cost < best.get(here)!.cost)) here = id
    if (here === undefined) return null
    const way = best.get(here)!
    if (here === to) return way
    left.delete(here)
    for (const link of links) {
      const next = link.from === here ? link.to : link.to === here ? link.from : undefined
      if (!next || !left.has(next) || cut.has(linkId(link))) continue
      const cost = way.cost + (link.cost ?? 1)
      if (cost < (best.get(next)?.cost ?? Infinity)) best.set(next, { places: [...way.places, next], links: new Set([...way.links, linkId(link)]), cost })
    }
  }
  return null
}
