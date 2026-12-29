import { createContext } from 'react'

/** On a question answered by tapping its picture (ChoiceScreen), the drawing's parts are the options. */
export interface Pick {
  picked: ReadonlySet<string>
  /** Picks marked wrong by the last Check. */
  off: ReadonlySet<string>
  /** The right parts, once the question is done. */
  right: ReadonlySet<string>
  onPick: (part: string) => void
}

export const PickContext = createContext<Pick | null>(null)
