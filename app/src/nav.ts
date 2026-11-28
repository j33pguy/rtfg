/**
 * Navigation state: a pure reducer, no bridge calls.
 *
 * Home (list of categories) -> Category page (list of entry cmds) -> Card (one entry).
 * Lists scroll natively on the glasses and the OS keeps double-tap and swipes while a list is
 * showing, so every category page has an explicit "< Back" row. Double-tap still works as back
 * wherever the glasses deliver it.
 */
import type { Pack } from './pack'

export const ENTRIES_PER_PAGE = 18 // 18 entries + "< Back" + "More >" = 20 rows, the list maximum
export const BACK_ROW = '< Back'
export const MORE_ROW = 'More >'

export type State =
  | { readonly screen: 'home' }
  | { readonly screen: 'category'; readonly cat: number; readonly page: number }
  | { readonly screen: 'card'; readonly cat: number; readonly entry: number }

export type Input =
  | { readonly kind: 'tap'; readonly index?: number }
  | { readonly kind: 'double' }
  | { readonly kind: 'prev' }
  | { readonly kind: 'next' }

export type Effect = 'render' | 'exit' | 'none'

export interface Step {
  readonly state: State
  readonly effect: Effect
}

export const HOME: State = { screen: 'home' }

export function pageCount(entries: number): number {
  return Math.max(1, Math.ceil(entries / ENTRIES_PER_PAGE))
}

export function pageOf(entry: number): number {
  return Math.floor(entry / ENTRIES_PER_PAGE)
}

export interface PageRows {
  readonly rows: readonly string[]
  /** For each row: 'back', 'more', or the entry index it opens. */
  readonly targets: readonly ('back' | 'more' | number)[]
}

export function categoryRows(pack: Pack, cat: number, page: number): PageRows {
  const entries = pack.categories[cat].entries
  const start = page * ENTRIES_PER_PAGE
  const slice = entries.slice(start, start + ENTRIES_PER_PAGE)
  const rows: string[] = [BACK_ROW, ...slice.map((e) => e.cmd)]
  const targets: ('back' | 'more' | number)[] = ['back', ...slice.map((_, i) => start + i)]
  if (page < pageCount(entries.length) - 1) {
    rows.push(MORE_ROW)
    targets.push('more')
  }
  return { rows, targets }
}

const stay = (state: State): Step => ({ state, effect: 'none' })
const go = (state: State): Step => ({ state, effect: 'render' })

function back(state: State): Step {
  switch (state.screen) {
    case 'home':
      return { state, effect: 'exit' }
    case 'category':
      return go(state.page > 0 ? { ...state, page: state.page - 1 } : HOME)
    case 'card':
      return go({ screen: 'category', cat: state.cat, page: pageOf(state.entry) })
  }
}

export function reduce(pack: Pack, state: State, input: Input): Step {
  if (input.kind === 'double') return back(state)
  switch (state.screen) {
    case 'home': {
      if (input.kind !== 'tap' || input.index === undefined) return stay(state)
      const cat = input.index
      if (cat < 0 || cat >= pack.categories.length) return stay(state)
      return go({ screen: 'category', cat, page: 0 })
    }
    case 'category': {
      if (input.kind !== 'tap' || input.index === undefined) return stay(state)
      const target = categoryRows(pack, state.cat, state.page).targets[input.index]
      if (target === undefined) return stay(state)
      if (target === 'back') return back(state)
      if (target === 'more') return go({ ...state, page: state.page + 1 })
      return go({ screen: 'card', cat: state.cat, entry: target })
    }
    case 'card': {
      const last = pack.categories[state.cat].entries.length - 1
      if (input.kind === 'tap') return back(state) // nothing to open on a card; tap returns to the list
      const entry = input.kind === 'next' ? Math.min(state.entry + 1, last) : Math.max(state.entry - 1, 0)
      return entry === state.entry ? stay(state) : go({ ...state, entry })
    }
  }
}

/** Keeps a state valid after the pack changes underneath it. */
export function clampState(pack: Pack, state: State): State {
  if (state.screen === 'home') return state
  if (state.cat >= pack.categories.length) return HOME
  const n = pack.categories[state.cat].entries.length
  if (state.screen === 'category') return { ...state, page: Math.min(state.page, pageCount(n) - 1) }
  return { ...state, entry: Math.min(state.entry, n - 1) }
}
