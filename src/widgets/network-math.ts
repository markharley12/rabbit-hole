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
