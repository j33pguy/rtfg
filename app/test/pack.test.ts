import { describe, expect, it } from 'vitest'
import { PACK_URL, loadPack, parsePack, parsePackText, shouldReplace, type PackDeps } from '../src/pack'
import { realPack, testPack } from './fixtures'

const json = (v: unknown) => JSON.stringify(v)

describe('parsePack', () => {
  it('accepts the committed pack', () => {
    expect(parsePack(realPack)).not.toBeNull()
  })

  it.each([
    ['wrong schema', { ...testPack, schema: 2 }],
    ['bad version', { ...testPack, version: 'nope' }],
    ['no categories', { ...testPack, categories: [] }],
    ['non-ascii cmd', { ...testPack, categories: [{ ...testPack.categories[1], entries: [{ ...testPack.categories[1].entries[0], cmd: 'ls — all' }] }] }],
    ['cmd too long', { ...testPack, categories: [{ ...testPack.categories[1], entries: [{ ...testPack.categories[1].entries[0], cmd: 'x'.repeat(61) }] }] }],
    ['4 ex lines', { ...testPack, categories: [{ ...testPack.categories[1], entries: [{ ...testPack.categories[1].entries[0], ex: ['a', 'b', 'c', 'd'] }] }] }],
    ['bad id', { ...testPack, categories: [{ ...testPack.categories[1], id: 'Bad Id' }] }],
    ['leading space', { ...testPack, categories: [{ ...testPack.categories[1], entries: [{ ...testPack.categories[1].entries[0], say: ' hidden' }] }] }],
    ['duplicate entry ids', { ...testPack, categories: [{ ...testPack.categories[1], entries: [testPack.categories[1].entries[0], testPack.categories[1].entries[0]] }] }],
    ['duplicate category ids', { ...testPack, categories: [testPack.categories[1], testPack.categories[1]] }],
    ['bad tag', { ...testPack, categories: [{ ...testPack.categories[1], entries: [{ ...testPack.categories[1].entries[0], tags: ['Has Space'] }] }] }],
  ])('rejects %s', (_, v) => {
    expect(parsePack(v)).toBeNull()
  })

  it('rejects non-JSON and empty text', () => {
    expect(parsePackText('<html>rate limited</html>')).toBeNull()
    expect(parsePackText('')).toBeNull()
    expect(parsePackText(null)).toBeNull()
  })
})

function deps(over: Partial<PackDeps> & { store?: { v: string | null } } = {}): PackDeps & { store: { v: string | null }; urls: string[] } {
  const store = over.store ?? { v: null }
  const urls: string[] = []
  return {
    fetchText: async (url) => { urls.push(url); return json(testPack) },
    getCache: async () => store.v,
    setCache: async (t) => { store.v = t },
    bundled: realPack,
    ...over,
    store,
    urls,
  }
}

describe('loadPack', () => {
  it('live: fetches the raw GitHub URL and caches it', async () => {
    const d = deps()
    const r = await loadPack(d)
    expect(d.urls).toEqual([PACK_URL])
    expect(r).toEqual({ pack: testPack, source: 'live' })
    expect(d.store.v).toBe(json(testPack))
  })

  it('offline: falls back to the cached copy', async () => {
    const d = deps({ fetchText: async () => { throw new TypeError('Failed to fetch') }, store: { v: json(testPack) } })
    expect(await loadPack(d)).toEqual({ pack: testPack, source: 'cached' })
  })

  it('offline with no cache: bundled pack', async () => {
    const d = deps({ fetchText: async () => { throw new Error('timeout') } })
    expect(await loadPack(d)).toEqual({ pack: realPack, source: 'bundled' })
  })

  it('a bad response does not overwrite a good cache', async () => {
    const d = deps({ fetchText: async () => '{"schema":1}', store: { v: json(testPack) } })
    expect(await loadPack(d)).toEqual({ pack: testPack, source: 'cached' })
    expect(d.store.v).toBe(json(testPack))
  })

  it('a corrupt cache falls through to bundled', async () => {
    const d = deps({ fetchText: async () => { throw new Error('x') }, store: { v: 'garbage' } })
    expect((await loadPack(d)).source).toBe('bundled')
  })

  it('a failing cache write still returns the live pack', async () => {
    const d = deps({ setCache: async () => { throw new Error('full') } })
    expect((await loadPack(d)).source).toBe('live')
  })
})

describe('shouldReplace', () => {
  const live = { pack: testPack, source: 'live' as const }
  it('live replaces offline copies and other versions, not itself', () => {
    expect(shouldReplace({ pack: testPack, source: 'cached' }, live)).toBe(true)
    expect(shouldReplace({ pack: realPack, source: 'live' }, live)).toBe(true)
    expect(shouldReplace(live, live)).toBe(false)
  })
  it('an offline result never replaces what is showing', () => {
    expect(shouldReplace(live, { pack: realPack, source: 'bundled' })).toBe(false)
    expect(shouldReplace({ pack: realPack, source: 'bundled' }, { pack: testPack, source: 'cached' })).toBe(false)
  })
})
