import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { measureTextWrap } from '@evenrealities/pretext'
import { validateEvenHubPageContainer } from '@evenrealities/even_hub_sdk'
import { describe, expect, it } from 'vitest'
import { toContainers } from '../src/display'
import { HOME, pageCount, type State } from '../src/nav'
import type { LoadedPack } from '../src/pack'
import { CARD_PADDING, LOGO_H, LOGO_W, SCREEN_H, SCREEN_W, footerText, renderCard, screenFor, type Screen } from '../src/screens'
import { realPack, testPack } from './fixtures'

const LINE_H = 27
const PRINTABLE = /^[\x20-\x7e\n]*$/

function fits(content: string, w: number, h: number, pad: number): boolean {
  const lines = content.split('\n').reduce((n, l) => n + (l === '' ? 1 : measureTextWrap(l, w - 2 * pad).lineCount), 0)
  return lines * LINE_H <= h - 2 * pad
}

describe('fits()', () => {
  it('rejects text that would scroll', () => {
    expect(fits('one line', SCREEN_W, 36, 4)).toBe(true)
    expect(fits('one\ntwo', SCREEN_W, 36, 4)).toBe(false)
    expect(fits('x '.repeat(400), SCREEN_W, SCREEN_H, CARD_PADDING)).toBe(false)
  })
})

function allStates(pack = realPack): State[] {
  const states: State[] = [HOME]
  pack.categories.forEach((c, cat) => {
    for (let page = 0; page < pageCount(c.entries.length); page++) states.push({ screen: 'category', cat, page })
    c.entries.forEach((_, entry) => states.push({ screen: 'card', cat, entry }))
  })
  return states
}

const sources: LoadedPack['source'][] = ['live', 'cached', 'bundled']
const screens: [string, Screen][] = sources.flatMap((source) =>
  [realPack, testPack].flatMap((pack) => allStates(pack).map((s) => [`${source} ${JSON.stringify(s)}`, screenFor({ pack, source }, s)] as [string, Screen])),
)

describe('every screen fits the G2 container limits', () => {
  it.each(screens)('%s', (_, screen) => {
    const cs = screen.containers
    const texts = cs.filter((c) => c.kind === 'text')
    const lists = cs.filter((c) => c.kind === 'list')
    const images = cs.filter((c) => c.kind === 'image')
    expect(texts.length + lists.length).toBeLessThanOrEqual(8)
    expect(images.length).toBeLessThanOrEqual(4)
    expect(cs.filter((c) => c.kind !== 'image' && c.capture)).toHaveLength(1)
    expect(new Set(cs.map((c) => c.id)).size).toBe(cs.length)
    for (const c of cs) {
      expect(c.name.length).toBeLessThanOrEqual(16)
      expect(c.x >= 0 && c.y >= 0 && c.x + c.w <= SCREEN_W && c.y + c.h <= SCREEN_H).toBe(true)
      if (c.kind === 'image') {
        expect(c.w).toBeGreaterThanOrEqual(20)
        expect(c.w).toBeLessThanOrEqual(288)
        expect(c.h).toBeGreaterThanOrEqual(20)
        expect(c.h).toBeLessThanOrEqual(144)
      }
      if (c.kind === 'list') {
        expect(c.items.length).toBeGreaterThan(0)
        expect(c.items.length).toBeLessThanOrEqual(20)
        for (const item of c.items) {
          expect(item.length).toBeLessThanOrEqual(64)
          expect(item).toMatch(PRINTABLE)
          expect(item).not.toMatch(/^ /)
        }
      }
      if (c.kind === 'text') {
        expect(c.content.length).toBeLessThanOrEqual(999)
        expect(c.content).toMatch(PRINTABLE) // no glyphs the firmware font lacks
        for (const line of c.content.split('\n')) expect(line).not.toMatch(/^ /) // leading spaces are dropped
        // Overflowing text scrolls and swallows swipes: every text must fit its box.
        expect(fits(c.content, c.w, c.h, c.padding ?? 4)).toBe(true)
      }
    }
    expect(validateEvenHubPageContainer(toContainers(cs))).toEqual({ valid: true })
  })
})

describe('home', () => {
  it('header and footer copy', () => {
    const home = screenFor({ pack: realPack, source: 'cached' }, HOME)
    const text = home.containers.filter((c) => c.kind === 'text').map((c) => c.kind === 'text' && c.content)
    expect(text).toContain('RTFG // j33pguy')
    expect(text).toContain(`pack ${realPack.version}  cached  DON'T PANIC`)
  })

  it('live footer omits the cached marker', () => {
    expect(footerText({ pack: realPack, source: 'live' })).toBe(`pack ${realPack.version}  DON'T PANIC`)
  })

  it('logo container matches the committed PNG', () => {
    const png = readFileSync(fileURLToPath(new URL('../src/assets/logo.png', import.meta.url)))
    expect(png.readUInt32BE(16)).toBe(LOGO_W)
    expect(png.readUInt32BE(20)).toBe(LOGO_H)
    expect(png[24]).toBe(1) // bit depth 1
  })
})

describe('card', () => {
  it('matches render_card() in tools/build.py', () => {
    const e = { id: 'x', cmd: 'ls -la', say: 'List all files.', ex: ['ls -la /tmp'], tags: ['t'] }
    expect(renderCard('Files', 2, 14, e)).toBe('Files  2/14\n\nls -la\nList all files.\n\nls -la /tmp')
    expect(renderCard('Files', 2, 14, { ...e, ex: undefined })).toBe('Files  2/14\n\nls -la\nList all files.')
  })

  it('uses the card padding', () => {
    const s = screenFor({ pack: realPack, source: 'live' }, { screen: 'card', cat: 0, entry: 0 })
    expect(s.containers[0]).toMatchObject({ padding: CARD_PADDING, capture: true, w: SCREEN_W, h: SCREEN_H })
  })
})
