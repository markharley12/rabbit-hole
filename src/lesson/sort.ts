// The logic of a sorting screen, apart from the screen: the draft's encoding and the grading. Pure.
//
// Progress encoding (also documented on SortBlock): values of an attempt and of the draft are
// { sorted: "mars:rock,titan:ice", seed: "k3x9" }, in the block's own order; an item not yet put
// anywhere is left out.

import { seededShuffle } from './seed.ts'
import type { SortBlock, SortItem } from './types.ts'

/** Wrong tries after which "Show the answer" appears, as on a choice screen. */
export const SORT_REVEAL_AFTER = 2

/** Item id to group id. */
export type Placement = Readonly<Record<string, string>>

/** The items in the order this seed shows them. */
export const shownItems = (block: SortBlock, seed: string): SortItem[] => seededShuffle(block.items, seed)

export const rightPlaces = (block: SortBlock): Placement => Object.fromEntries(block.items.map((i) => [i.id, i.group]))

/** The placement from stored values: only items and groups that still exist. */
export function parseSorted(block: SortBlock, values: Record<string, string> | undefined): Placement {
  const pairs = (values?.sorted ?? '').split(',').map((pair) => pair.split(':'))
  return Object.fromEntries(pairs.filter(([item, group]) => block.items.some((i) => i.id === item) && block.groups.some((g) => g.id === group)))
}

export const sortValues = (block: SortBlock, placed: Placement, seed: string): Record<string, string> => ({
  sorted: block.items.filter((i) => placed[i.id]).map((i) => `${i.id}:${placed[i.id]}`).join(','),
  seed,
})

/** How wide each group's button must be, in px, when every item is short enough to sit on one line with its buttons on a phone; else null. */
export function besideWidth(block: SortBlock): number | null {
  const longest = (texts: string[]) => Math.max(...texts.map((t) => t.length))
  // A group's name may take two lines, so its longest word is what counts.
  const button = Math.max(48, Math.ceil(longest(block.groups.flatMap((g) => g.name.split(' '))) * 7.2 + 14), Math.ceil((longest(block.groups.map((g) => g.name)) * 7.2) / 1.6 + 14))
  const item = longest(block.items.map((i) => i.text)) * 8.4
  return item + 10 + block.groups.length * (button + 6) <= 330 ? button : null
}

export const allPlaced = (block: SortBlock, placed: Placement) => block.items.every((i) => placed[i.id])

export type SortVerdict = { status: 'correct' } | { status: 'wrong'; right: number; firstOut: SortItem }

/** `shown` is the order on screen: the one marked is the first wrong one from the top. */
export function gradeSort(shown: readonly SortItem[], placed: Placement): SortVerdict {
  const out = shown.filter((i) => placed[i.id] !== i.group)
  return out.length ? { status: 'wrong', right: shown.length - out.length, firstOut: out[0] } : { status: 'correct' }
}
