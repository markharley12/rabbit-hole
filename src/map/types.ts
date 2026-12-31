/** One node of `content/<field>/map.json`, as tools/build_maths_map.py writes it or tools/build_subjects_map.py. */
export interface MapNode {
  /** The MSC code when there is one (`15Axx`), otherwise a slug of the name. */
  id: string
  name: string
  code?: string
  /** Copied from the source; the root and one grouping ("Mechanics") have none. */
  rank?: string
  aliases?: string[]
  /** A section's MSC topics; a subject's sections as MSC names them. */
  items?: string[]
  description?: string
  url?: string
  urlTitle?: string
  /** The closest categories in published classifications (the subjects outside maths). */
  matches?: { in: string; name: string; url?: string }[]
  children?: MapNode[]
}

export interface MapSource {
  name: string
  url: string
  licence: string
  licence_url?: string
  /** Only its category names are referred to, so there is no licence to state. */
  cited?: boolean
  note?: string
}

export interface MapDocument {
  format: number
  id: string
  title: string
  totals: { nodes: number; leaves: number; topics: number }
  sources: MapSource[]
  /** Only a map a tool built from another repo has this. */
  builtFrom?: { repo: string; path: string; commit: string; dirty?: boolean }
  root: MapNode
}
