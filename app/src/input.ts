/**
 * Turns raw EvenHub events into app inputs. Same mapping for temple touchpads and the R1 ring:
 * swipe = move (prev/next entry on a card), tap = open, double tap = back. Long press is unused.
 */
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import type { Input } from './nav'

export type AppEvent = Input | { readonly kind: 'foreground' } | { readonly kind: 'background' }

// CLICK_EVENT is 0 and zero values are omitted on the wire, so a missing type means a tap.
// A type we do not recognise is dropped, never guessed as a tap.
function typeOf(raw: unknown): OsEventTypeList | undefined {
  if (raw === undefined || raw === null) return OsEventTypeList.CLICK_EVENT
  return OsEventTypeList.fromJson(raw)
}

function gesture(t: OsEventTypeList | undefined, index?: number): AppEvent | null {
  switch (t) {
    case OsEventTypeList.CLICK_EVENT:
      return { kind: 'tap', index }
    case OsEventTypeList.DOUBLE_CLICK_EVENT:
      return { kind: 'double' }
    case OsEventTypeList.SCROLL_TOP_EVENT:
      return { kind: 'prev' }
    case OsEventTypeList.SCROLL_BOTTOM_EVENT:
      return { kind: 'next' }
    default:
      return null
  }
}

export function toAppEvent(ev: EvenHubEvent): AppEvent | null {
  if (ev.listEvent) {
    const t = typeOf(ev.listEvent.eventType)
    // Lists scroll natively; only taps and double taps matter. Index 0 is also omitted on the wire.
    if (t === OsEventTypeList.CLICK_EVENT) return { kind: 'tap', index: ev.listEvent.currentSelectItemIndex ?? 0 }
    if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) return { kind: 'double' }
    return null
  }
  if (ev.textEvent) return gesture(typeOf(ev.textEvent.eventType))
  if (ev.sysEvent) {
    const t = typeOf(ev.sysEvent.eventType)
    if (t === OsEventTypeList.FOREGROUND_ENTER_EVENT) return { kind: 'foreground' }
    if (
      t === OsEventTypeList.FOREGROUND_EXIT_EVENT ||
      t === OsEventTypeList.ABNORMAL_EXIT_EVENT ||
      t === OsEventTypeList.SYSTEM_EXIT_EVENT
    ) {
      return { kind: 'background' }
    }
    if (ev.sysEvent.imuData) return null
    return gesture(t)
  }
  return null
}
