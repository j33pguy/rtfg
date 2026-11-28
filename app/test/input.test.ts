import { describe, expect, it } from 'vitest'
import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'
import { toAppEvent } from '../src/input'

const ev = (e: Partial<EvenHubEvent>) => e as EvenHubEvent

describe('toAppEvent', () => {
  it('missing eventType is a tap (CLICK_EVENT=0 is omitted on the wire)', () => {
    expect(toAppEvent(ev({ textEvent: { containerID: 1 } as never }))).toEqual({ kind: 'tap', index: undefined })
    expect(toAppEvent(ev({ sysEvent: {} as never }))).toEqual({ kind: 'tap', index: undefined })
  })

  it('list tap with omitted index means row 0', () => {
    expect(toAppEvent(ev({ listEvent: {} as never }))).toEqual({ kind: 'tap', index: 0 })
    expect(toAppEvent(ev({ listEvent: { currentSelectItemIndex: 3 } as never }))).toEqual({ kind: 'tap', index: 3 })
  })

  it('list scrolls are native and ignored; list double tap is back', () => {
    expect(toAppEvent(ev({ listEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } as never }))).toBeNull()
    expect(toAppEvent(ev({ listEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } as never }))).toEqual({ kind: 'double' })
  })

  it('text swipes map to prev/next, same for sys events (ring)', () => {
    expect(toAppEvent(ev({ textEvent: { eventType: OsEventTypeList.SCROLL_TOP_EVENT } as never }))).toEqual({ kind: 'prev' })
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.SCROLL_BOTTOM_EVENT } as never }))).toEqual({ kind: 'next' })
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } as never }))).toEqual({ kind: 'double' })
  })

  it('lifecycle events', () => {
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_ENTER_EVENT } as never }))).toEqual({ kind: 'foreground' })
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.FOREGROUND_EXIT_EVENT } as never }))).toEqual({ kind: 'background' })
  })

  it('unknown event types are dropped, not treated as taps', () => {
    expect(toAppEvent(ev({ textEvent: { eventType: 42 } as never }))).toBeNull()
    expect(toAppEvent(ev({ listEvent: { eventType: 'WHATEVER' } as never }))).toBeNull()
    expect(toAppEvent(ev({ sysEvent: { eventType: 99 } as never }))).toBeNull()
  })

  it('long press is unused', () => {
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_EVENT } as never }))).toBeNull()
    expect(toAppEvent(ev({ sysEvent: { eventType: OsEventTypeList.LONG_PRESS_RELEASE_EVENT } as never }))).toBeNull()
  })
})
