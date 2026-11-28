import packJson from '../../dist/pack.json'
import { parsePack, type Category, type Entry, type LoadedPack, type Pack } from '../src/pack'

export const realPack: Pack = parsePack(packJson)!

export function entry(i: number): Entry {
  return { id: `e${i}`, cmd: `cmd ${i}`, say: `does thing ${i}`, tags: ['t'] }
}

export function category(id: string, n: number): Category {
  return { id, title: id.toUpperCase(), order: 1, entries: Array.from({ length: n }, (_, i) => entry(i)) }
}

/** big: 40 entries (3 pages), small: 5 entries, exact: 18 entries (one full page). */
export const testPack: Pack = {
  schema: 1,
  version: 'abcdef01',
  categories: [category('big', 40), category('small', 5), category('exact', 18)],
}

export const live = (pack: Pack): LoadedPack => ({ pack, source: 'live' })
