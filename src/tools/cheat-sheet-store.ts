// Fetching a course's cheat sheet.

import type { CheatSheet as Sheet } from '../lesson/types.ts'
import { forgetFetched, useFetched } from './fetched.ts'
import type { Fetched } from './fetched.ts'

export const forgetFetchedSheets = forgetFetched

export const useSheet = (url: string): Fetched<Sheet> => useFetched<Sheet>(url)
