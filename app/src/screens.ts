/**
 * Screen layouts as plain data. main.ts turns these into SDK container objects.
 * Pure so the tests can check every screen against the G2 container limits.
 */
import { pxTruncate } from '@evenrealities/pretext'
import { categoryRows, pageCount, type State } from './nav'
import type { Entry, LoadedPack, Pack } from './pack'

export const SCREEN_W = 576
export const SCREEN_H = 288
export const DIM = 2 // textColor for secondary text (0-4)
export const LOGO_W = 139 // must match app/src/assets/logo.png (tested)
export const LOGO_H = 128
export const CARD_PADDING = 6
export const LIST_ITEM_MARGIN_PX = 24 // room for the selection border inside a list row

export interface TextSpec {
  readonly kind: 'text'
  readonly id: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly content: string
  readonly color?: number
  readonly padding?: number
  readonly capture: boolean
}

export interface ListSpec {
  readonly kind: 'list'
  readonly id: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly items: readonly string[]
  readonly capture: boolean
}

export interface ImageSpec {
  readonly kind: 'image'
  readonly id: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export type ContainerSpec = TextSpec | ListSpec | ImageSpec

export interface Screen {
  readonly key: string // same key => same container layout
  readonly containers: readonly ContainerSpec[]
}

/** Card text. Keep in sync with render_card() in tools/build.py. */
export function renderCard(title: string, n: number, total: number, e: Entry): string {
  const lines = [`${title}  ${n}/${total}`, '', e.cmd, e.say]
  if (e.ex && e.ex.length > 0) lines.push('', ...e.ex)
  return lines.join('\n')
}

export function footerText(loaded: LoadedPack): string {
  const parts = [`pack ${loaded.pack.version}`]
  if (loaded.source !== 'live') parts.push(loaded.source) // "cached" or "bundled"
  parts.push("DON'T PANIC")
  return parts.join('  ')
}

function fitRow(text: string, widthPx: number): string {
  return pxTruncate(text, widthPx - LIST_ITEM_MARGIN_PX)
}

const HEADER_H = 36
const FOOTER_H = 36

function homeScreen(loaded: LoadedPack): Screen {
  const listX = LOGO_W + 24
  const listW = SCREEN_W - listX
  const midH = SCREEN_H - HEADER_H - FOOTER_H
  return {
    key: 'home',
    containers: [
      { kind: 'text', id: 1, name: 'hdr', x: 0, y: 0, w: SCREEN_W, h: HEADER_H, content: 'RTFG // j33pguy', color: DIM, capture: false },
      { kind: 'image', id: 2, name: 'logo', x: 8, y: HEADER_H + Math.floor((midH - LOGO_H) / 2), w: LOGO_W, h: LOGO_H },
      {
        kind: 'list', id: 3, name: 'cats', x: listX, y: HEADER_H, w: listW, h: midH,
        items: loaded.pack.categories.map((c) => fitRow(c.title, listW)), capture: true,
      },
      { kind: 'text', id: 4, name: 'ftr', x: 0, y: SCREEN_H - FOOTER_H, w: SCREEN_W, h: FOOTER_H, content: footerText(loaded), color: DIM, capture: false },
    ],
  }
}

function categoryScreen(pack: Pack, cat: number, page: number): Screen {
  const c = pack.categories[cat]
  const { rows } = categoryRows(pack, cat, page)
  const pages = pageCount(c.entries.length)
  const title = pages > 1 ? `${c.title}  ${page + 1}/${pages}` : c.title
  return {
    key: 'category',
    containers: [
      { kind: 'text', id: 1, name: 'hdr', x: 0, y: 0, w: SCREEN_W, h: HEADER_H, content: title, color: DIM, capture: false },
      {
        kind: 'list', id: 2, name: 'items', x: 0, y: HEADER_H, w: SCREEN_W, h: SCREEN_H - HEADER_H,
        items: rows.map((r) => fitRow(r, SCREEN_W)), capture: true,
      },
    ],
  }
}

function cardScreen(pack: Pack, cat: number, entry: number): Screen {
  const c = pack.categories[cat]
  return {
    key: 'card',
    containers: [
      {
        kind: 'text', id: 1, name: 'card', x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, padding: CARD_PADDING,
        content: renderCard(c.title, entry + 1, c.entries.length, c.entries[entry]), capture: true,
      },
    ],
  }
}

export function screenFor(loaded: LoadedPack, state: State): Screen {
  switch (state.screen) {
    case 'home':
      return homeScreen(loaded)
    case 'category':
      return categoryScreen(loaded.pack, state.cat, state.page)
    case 'card':
      return cardScreen(loaded.pack, state.cat, state.entry)
  }
}
