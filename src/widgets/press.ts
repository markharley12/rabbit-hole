import type { KeyboardEvent } from 'react'

/** Makes a shape in a picture a button: by tap, by Enter and by space. */
export const press = (label: string, on: boolean, act: () => void) => ({
  role: 'button',
  tabIndex: 0,
  'aria-label': label,
  'aria-pressed': on,
  onClick: act,
  onKeyDown: (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    act()
  },
})
