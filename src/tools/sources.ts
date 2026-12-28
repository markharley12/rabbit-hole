// Which of a course's facts and pages a lesson rests on. Pure; the panel is Sources.tsx.

import type { Fact, FactFile, FactSource } from '../lesson/types.ts'
import { formatChecked } from '../resources.ts'

export interface SourceGroup {
  source: FactSource
  facts: Fact[]
}

/** The pages behind one lesson, in the file's order, each with the lesson's facts that it backs. */
export function lessonSources(file: FactFile, lessonId: string): SourceGroup[] {
  const facts = file.facts.filter((fact) => fact.used.some((use) => use.lesson === lessonId))
  return file.sources
    .map((source) => ({ source, facts: facts.filter((fact) => fact.sources.includes(source.id)) }))
    .filter((group) => group.facts.length > 0)
}

/** "2020" as it is, "2020-12" as "Dec 2020", a full date as "28 Dec 2020". */
export function formatAsOf(asOf: string): string {
  if (/^\d{4}$/.test(asOf)) return asOf
  if (/^\d{4}-\d{2}$/.test(asOf)) return formatChecked(`${asOf}-01`).replace(/^\d+ /, '')
  return formatChecked(asOf)
}

/** The day the least recently read page was read: every page was read then or later. */
export function oldestChecked(groups: SourceGroup[]): string | undefined {
  return groups.map((group) => group.source.checked).sort()[0]
}
