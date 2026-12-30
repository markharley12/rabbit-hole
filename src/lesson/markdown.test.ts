import { expect, it } from 'vitest'
import { renderMarkdown } from './markdown.ts'

it('holds maths and the punctuation around it on one line, and leaves the rest alone', () => {
  const glued = (text: string) => [...renderMarkdown(text, { inline: true }).matchAll(/<span class="glue">([(“]*)<span class="katex">/g)].length
  expect(glued('cat $(1, 1)$, kitten $x$.')).toBe(2)
  expect(glued('(see $x$)')).toBe(1)
  expect(glued('so $x$ is')).toBe(0)
  expect(glued('$0.73\\,(1, 2) + 0.27\\,(3, 4)$?')).toBe(0) // long: must be free to break inside
  expect(renderMarkdown('is it $x$? Yes', { inline: true })).toMatch(/\?<\/span> Yes$/)
})

it('does not put display maths in a line of its own with text', () => {
  expect(renderMarkdown('$$x = 1$$')).not.toContain('glue')
})
