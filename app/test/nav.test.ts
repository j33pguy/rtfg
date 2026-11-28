import { describe, expect, it } from 'vitest'
import { BACK_ROW, ENTRIES_PER_PAGE, HOME, MORE_ROW, categoryRows, clampState, pageCount, reduce, type State } from '../src/nav'
import { testPack, realPack } from './fixtures'

describe('pagination', () => {
  it('counts pages', () => {
    expect(pageCount(1)).toBe(1)
    expect(pageCount(18)).toBe(1)
    expect(pageCount(19)).toBe(2)
    expect(pageCount(40)).toBe(3)
  })

  it('first page: Back, 18 entries, More', () => {
    const { rows, targets } = categoryRows(testPack, 0, 0)
    expect(rows).toHaveLength(20)
    expect(rows[0]).toBe(BACK_ROW)
    expect(rows[19]).toBe(MORE_ROW)
    expect(targets.slice(1, 19)).toEqual(Array.from({ length: 18 }, (_, i) => i))
  })

  it('last page has no More row', () => {
    const { rows, targets } = categoryRows(testPack, 0, 2)
    expect(rows).toEqual([BACK_ROW, 'cmd 36', 'cmd 37', 'cmd 38', 'cmd 39'])
    expect(targets).toEqual(['back', 36, 37, 38, 39])
  })

  it('a category of exactly one page has no More row', () => {
    expect(categoryRows(testPack, 2, 0).rows).toHaveLength(ENTRIES_PER_PAGE + 1)
  })

  it('never exceeds the 20-row list limit for the real pack', () => {
    realPack.categories.forEach((c, cat) => {
      for (let p = 0; p < pageCount(c.entries.length); p++) {
        expect(categoryRows(realPack, cat, p).rows.length).toBeLessThanOrEqual(20)
      }
    })
  })
})

describe('reduce', () => {
  const step = (s: State, input: Parameters<typeof reduce>[2]) => reduce(testPack, s, input)

  it('home: tap opens the category under the cursor', () => {
    expect(step(HOME, { kind: 'tap', index: 1 })).toEqual({ state: { screen: 'category', cat: 1, page: 0 }, effect: 'render' })
  })

  it('home: double tap asks to exit', () => {
    expect(step(HOME, { kind: 'double' }).effect).toBe('exit')
  })

  it('home: out-of-range tap and swipes do nothing', () => {
    expect(step(HOME, { kind: 'tap', index: 9 }).effect).toBe('none')
    expect(step(HOME, { kind: 'next' }).effect).toBe('none')
  })

  it('category: tap entry opens its card, page offset applied', () => {
    expect(step({ screen: 'category', cat: 0, page: 1 }, { kind: 'tap', index: 1 }).state).toEqual({ screen: 'card', cat: 0, entry: 18 })
  })

  it('category: More goes to next page, Back to previous page then Home', () => {
    expect(step({ screen: 'category', cat: 0, page: 0 }, { kind: 'tap', index: 19 }).state).toEqual({ screen: 'category', cat: 0, page: 1 })
    expect(step({ screen: 'category', cat: 0, page: 1 }, { kind: 'tap', index: 0 }).state).toEqual({ screen: 'category', cat: 0, page: 0 })
    expect(step({ screen: 'category', cat: 0, page: 0 }, { kind: 'tap', index: 0 }).state).toEqual(HOME)
    expect(step({ screen: 'category', cat: 0, page: 0 }, { kind: 'double' }).state).toEqual(HOME)
  })

  it('card: swipes move between entries across page boundaries and clamp at the ends', () => {
    expect(step({ screen: 'card', cat: 0, entry: 17 }, { kind: 'next' }).state).toEqual({ screen: 'card', cat: 0, entry: 18 })
    expect(step({ screen: 'card', cat: 0, entry: 0 }, { kind: 'prev' }).effect).toBe('none')
    expect(step({ screen: 'card', cat: 0, entry: 39 }, { kind: 'next' }).effect).toBe('none')
  })

  it('card: back lands on the page that holds the entry', () => {
    expect(step({ screen: 'card', cat: 0, entry: 20 }, { kind: 'double' }).state).toEqual({ screen: 'category', cat: 0, page: 1 })
    expect(step({ screen: 'card', cat: 0, entry: 20 }, { kind: 'tap' }).state).toEqual({ screen: 'category', cat: 0, page: 1 })
  })

  it('clampState keeps positions valid when the pack shrinks', () => {
    const small = { ...testPack, categories: [testPack.categories[1]] }
    expect(clampState(small, { screen: 'card', cat: 0, entry: 30 })).toEqual({ screen: 'card', cat: 0, entry: 4 })
    expect(clampState(small, { screen: 'category', cat: 0, page: 2 })).toEqual({ screen: 'category', cat: 0, page: 0 })
    expect(clampState(small, { screen: 'card', cat: 2, entry: 0 })).toEqual(HOME)
  })
})
