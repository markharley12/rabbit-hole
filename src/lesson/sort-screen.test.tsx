import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ChoiceScreen } from './ChoiceScreen.tsx'
import { SortScreen } from './SortScreen.tsx'
import type { Attempt, StepRecord } from './progress.ts'
import { besideWidth, parseSorted, sortValues } from './sort.ts'
import type { ChoiceBlock, SortBlock } from './types.ts'

afterEach(cleanup)

const sort: SortBlock = {
  type: 'sort',
  id: 'rock-or-ice',
  prompt: 'What is it mostly made of?',
  groups: [
    { id: 'rock', name: 'Rock' },
    { id: 'ice', name: 'Ice' },
  ],
  items: [
    { id: 'mars', text: 'Mars', group: 'rock', say: 'Mars is rock.' },
    { id: 'venus', text: 'Venus', group: 'rock', say: 'Venus is rock.' },
    { id: 'comet', text: 'A comet', group: 'ice', say: 'A comet is ice.' },
  ],
  next: 'On',
}

const picture: ChoiceBlock = {
  type: 'choice',
  id: 'tap-it',
  prompt: 'Tap the wide one.',
  widget: {
    name: 'drawing',
    params: {
      alt: 'Two boxes.',
      height: 100,
      parts: [
        { id: 'left', name: 'The left box', say: 'Not shown.' },
        { id: 'right', name: 'The right box', say: 'Not shown.' },
      ],
      shapes: [
        { kind: 'rect', x: 10, y: 10, w: 40, h: 40, tone: 'blue', part: 'left' },
        { kind: 'rect', x: 100, y: 10, w: 180, h: 40, tone: 'red', part: 'right' },
      ],
    },
  },
  options: [
    { id: 'a', text: 'The left box', part: 'left', correct: false, say: 'It is 40 wide.' },
    { id: 'b', text: 'The right box', part: 'right', correct: true, say: 'It is 180 wide.' },
  ],
  next: 'On',
}

function show(block: SortBlock | ChoiceBlock, start: Partial<StepRecord> = {}) {
  const drafts: Record<string, string>[] = []
  const attempts: Attempt[] = []
  const onNext = vi.fn()
  function Harness() {
    const [record, setRecord] = useState<StepRecord>({ attempts: 0, solved: false, hints: 0, log: [], ...start } as StepRecord)
    const shared = {
      record,
      onDraft: (values: Record<string, string>) => void drafts.push(values),
      onAttempt: (attempt: Attempt) => {
        attempts.push(attempt)
        setRecord((r) => ({ ...r, attempts: r.attempts + 1, solved: attempt.result === 'correct' }))
      },
      onHint: () => {},
      onReveal: () => setRecord((r) => ({ ...r, revealed: true })),
      onNext,
    }
    return block.type === 'sort' ? <SortScreen block={block} {...shared} /> : <ChoiceScreen block={block} {...shared} />
  }
  render(<Harness />)
  return { drafts, attempts, onNext }
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const put = (item: string, group: string) => fireEvent.click(within(screen.getByRole('group', { name: new RegExp(`^${item}`) })).getByRole('button', { name: group }))

describe('a sorting screen', () => {
  it('waits for every item, marks only the first wrong one, and says why once it is right', () => {
    const { drafts, attempts, onNext } = show(sort)
    put('Mars', 'Ice')
    put('Venus', 'Ice')
    expect(button('Check').disabled).toBe(true)
    put('A comet', 'Ice')
    fireEvent.click(button('Check'))
    expect(screen.getByRole('status').textContent).toContain('1 of 3 are in the right group')
    expect(document.querySelectorAll('.sort-row.off')).toHaveLength(1)
    expect(screen.queryByText('Mars is rock.')).toBeNull()
    put('Mars', 'Rock')
    put('Venus', 'Rock')
    fireEvent.click(button('Check'))
    expect(attempts.map((a) => a.result)).toEqual(['wrong', 'correct'])
    expect(attempts[1].values.sorted).toBe('mars:rock,venus:rock,comet:ice')
    expect(drafts.at(-1)!.sorted).toBe(attempts[1].values.sorted)
    expect(screen.getByText('A comet is ice.')).toBeTruthy()
    fireEvent.click(button('On'))
    expect(onNext).toHaveBeenCalled()
  })

  it('offers the answer after two wrong tries, and then shows it', () => {
    show(sort, { attempts: 2 })
    fireEvent.click(button('Show the answer'))
    expect(within(screen.getByRole('group', { name: 'Mars' })).getByRole('button', { name: 'Rock' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('keeps a draft, without what no longer exists', () => {
    expect(parseSorted(sort, { sorted: 'mars:rock,gone:ice,comet:gas' })).toEqual({ mars: 'rock' })
    expect(sortValues(sort, { comet: 'ice', mars: 'rock' }, 's')).toEqual({ sorted: 'mars:rock,comet:ice', seed: 's' })
  })
})

describe('a choice answered on the picture', () => {
  it('is picked by tapping a part, with no rows', () => {
    const { attempts } = show(picture)
    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(button('Check').disabled).toBe(true)
    fireEvent.click(button('The left box'))
    expect(button('The left box').getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByText('Not shown.')).toBeNull()
    fireEvent.click(button('Check'))
    expect(screen.getByRole('status').textContent).toContain('It is 40 wide.')
    fireEvent.keyDown(button('The right box'), { key: 'Enter' })
    fireEvent.click(button('Check'))
    expect(attempts.map((a) => a.values.picked)).toEqual(['a', 'b'])
    expect(screen.getByText('The right box. Right.')).toBeTruthy()
    fireEvent.click(button('The left box'))
    expect(button('The right box').getAttribute('aria-pressed')).toBe('true')
  })
})

it('puts short things on one line with their buttons, all of them or none', () => {
  const button = besideWidth(sort)!
  expect(button).toBeGreaterThanOrEqual(48)
  const long = { ...sort, items: [...sort.items, { id: 'x', text: 'A dwarf planet far beyond Neptune', group: 'ice', say: 'Ice.' }] }
  expect(besideWidth(long)).toBeNull()
  const { container, rerender } = render(<SortScreen block={sort} record={undefined} onDraft={vi.fn()} onAttempt={vi.fn()} onHint={vi.fn()} onReveal={vi.fn()} onNext={vi.fn()} />)
  expect(container.querySelector('.sort-list.beside')).toBeTruthy()
  rerender(<SortScreen block={long} record={undefined} onDraft={vi.fn()} onAttempt={vi.fn()} onHint={vi.fn()} onReveal={vi.fn()} onNext={vi.fn()} />)
  expect(container.querySelector('.sort-list.beside')).toBeNull()
})
