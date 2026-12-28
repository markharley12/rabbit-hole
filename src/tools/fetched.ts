// A JSON file fetched when a panel first asks for it, then kept for the visit,
// so opening the panel again is instant. Kept apart from the components so the
// cache can be reset in tests.

import { useEffect, useState } from 'react'

export type Fetched<T> = { state: 'loading' } | { state: 'failed'; reason: string } | { state: 'ready'; value: T }

const kept = new Map<string, unknown>()
export const forgetFetched = () => kept.clear()

export function useFetched<T>(url: string): Fetched<T> {
  const [loaded, setLoaded] = useState<Fetched<T>>(() => (kept.has(url) ? { state: 'ready', value: kept.get(url) as T } : { state: 'loading' }))
  useEffect(() => {
    if (kept.has(url)) return
    let live = true
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
        return response.json() as Promise<T>
      })
      .then((value) => {
        kept.set(url, value)
        if (live) setLoaded({ state: 'ready', value })
      })
      .catch((error: unknown) => live && setLoaded({ state: 'failed', reason: error instanceof Error ? error.message : String(error) }))
    return () => {
      live = false
    }
  }, [url])
  return loaded
}
