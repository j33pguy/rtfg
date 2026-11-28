/** The command pack: types, validation, and the fetch -> cache -> bundled loading chain. */

export interface Entry {
  readonly id: string
  readonly cmd: string
  readonly say: string
  readonly ex?: readonly string[]
  readonly tags: readonly string[]
}

export interface Category {
  readonly id: string
  readonly title: string
  readonly order: number
  readonly entries: readonly Entry[]
}

export interface Pack {
  readonly schema: number
  readonly version: string
  readonly categories: readonly Category[]
}

export type PackSource = 'live' | 'cached' | 'bundled'

export interface LoadedPack {
  readonly pack: Pack
  readonly source: PackSource
}

export const PACK_URL = 'https://raw.githubusercontent.com/j33pguy/rtfg/main/dist/pack.json'
export const CACHE_KEY = 'rtfg.pack'
export const FETCH_TIMEOUT_MS = 8000

// Limits mirror tools/build.py. A fetched pack is external data: check it before trusting it.
const LIMITS = { title: 20, cmd: 60, say: 90, exLines: 3, exLine: 48, entries: 99, categories: 20 }
const SCHEMA = 1
const ID_RE = /^[a-z0-9-]+$/
const PRINTABLE_ASCII_RE = /^[\x20-\x7e]*$/

function isText(v: unknown, max: number): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= max && PRINTABLE_ASCII_RE.test(v) && v.trim() === v
}

function isEntry(v: unknown): v is Entry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  if (typeof e.id !== 'string' || !ID_RE.test(e.id)) return false
  if (!isText(e.cmd, LIMITS.cmd) || !isText(e.say, LIMITS.say)) return false
  if (e.ex !== undefined) {
    if (!Array.isArray(e.ex) || e.ex.length === 0 || e.ex.length > LIMITS.exLines) return false
    if (!e.ex.every((l) => isText(l, LIMITS.exLine))) return false
  }
  return Array.isArray(e.tags) && e.tags.length > 0 && e.tags.every((t) => typeof t === 'string' && ID_RE.test(t))
}

function isCategory(v: unknown): v is Category {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    ID_RE.test(c.id) &&
    isText(c.title, LIMITS.title) &&
    typeof c.order === 'number' &&
    Array.isArray(c.entries) &&
    c.entries.length > 0 &&
    c.entries.length <= LIMITS.entries &&
    c.entries.every(isEntry) &&
    new Set(c.entries.map((e) => (e as Entry).id)).size === c.entries.length
  )
}

/** Returns the pack if `v` is a well-formed pack, else null. */
export function parsePack(v: unknown): Pack | null {
  if (typeof v !== 'object' || v === null) return null
  const p = v as Record<string, unknown>
  if (p.schema !== SCHEMA) return null
  if (typeof p.version !== 'string' || !/^[0-9a-f]{8}$/.test(p.version)) return null
  if (!Array.isArray(p.categories) || p.categories.length === 0 || p.categories.length > LIMITS.categories) return null
  if (!p.categories.every(isCategory)) return null
  if (new Set(p.categories.map((c) => (c as Category).id)).size !== p.categories.length) return null
  return v as Pack
}

export function parsePackText(text: string | null | undefined): Pack | null {
  if (!text) return null
  try {
    return parsePack(JSON.parse(text))
  } catch {
    return null
  }
}

export interface PackDeps {
  fetchText(url: string, timeoutMs: number): Promise<string>
  getCache(): Promise<string | null>
  setCache(text: string): Promise<void>
  bundled: Pack
  log?(msg: string): void
}

/** Live pack if the fetch works and validates (and cache it), else the cached copy, else the bundled one. */
export async function loadPack(deps: PackDeps): Promise<LoadedPack> {
  const log = deps.log ?? (() => {})
  try {
    const text = await deps.fetchText(PACK_URL, FETCH_TIMEOUT_MS)
    const pack = parsePackText(text)
    if (pack) {
      try {
        await deps.setCache(text)
      } catch (e) {
        log(`cache write failed: ${String(e)}`)
      }
      return { pack, source: 'live' }
    }
    log('fetched pack failed validation')
  } catch (e) {
    log(`fetch failed: ${String(e)}`)
  }
  try {
    const cached = parsePackText(await deps.getCache())
    if (cached) return { pack: cached, source: 'cached' }
  } catch (e) {
    log(`cache read failed: ${String(e)}`)
  }
  return { pack: deps.bundled, source: 'bundled' }
}

/** Only a live fetch replaces what is showing; an offline result never downgrades a newer pack. */
export function shouldReplace(current: LoadedPack | null, next: LoadedPack): boolean {
  if (!current) return true
  if (next.source === 'live') return next.pack.version !== current.pack.version || current.source !== 'live'
  return false
}
